"use strict";
var bcrypt = require('bcryptjs');
var csrf = require('csurf');
var passport = require('passport');
var LocalStrategy = require('passport-local').Strategy;
var crypto = require('crypto');

// Brute-force guard for POST /login: after MAX_FAILURES failed attempts from one
// IP, or against one username, within WINDOW_MS, further attempts get 429 until
// the window passes. In memory, per process.
var WINDOW_MS = 15 * 60 * 1000;
var MAX_FAILURES = 10;
var failures = new Map();

function failureKeys(req) {
  var username = (req.body && typeof req.body.username === 'string') ? req.body.username.toLowerCase() : '';
  return ['ip:' + (req.ip || (req.connection && req.connection.remoteAddress) || ''), 'user:' + username];
}

function isLockedOut(req, now) {
  return failureKeys(req).some(function(key) {
    var entry = failures.get(key);
    if (!entry) return false;
    if (now - entry.first > WINDOW_MS) { failures.delete(key); return false; }
    return entry.count >= MAX_FAILURES;
  });
}

function recordFailure(req, now) {
  failureKeys(req).forEach(function(key) {
    var entry = failures.get(key);
    if (!entry || now - entry.first > WINDOW_MS) entry = { first: now, count: 0 };
    entry.count++;
    failures.set(key, entry);
  });
}

function clearFailures(req) {
  failureKeys(req).forEach(function(key) { failures.delete(key); });
}

// Constant-time string comparison for plaintext passwords
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  var ha = crypto.createHash('sha256').update(a).digest();
  var hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/**
 * Constructor for Authentication class
 *
 * @class Authentication
 * @param {Object[]} validUsers
 * @param {boolean} useEncryptedPasswords
 */
function Authentication(validUsers, useEncryptedPasswords, mountPath) {
  this.validUsers = validUsers;
  this.useEncryptedPasswords = useEncryptedPasswords || false;
  this.mountPath = mountPath;
}

function initialize(app, options) {
  options = options || {};
  var self = this;
  passport.use('local', new LocalStrategy(
    function(username, password, cb) {
      var match = self.authenticate({
        name: username,
        pass: password
      });
      if (!match.matchingUsername) {
        return cb(null, false, { message: 'Invalid username or password' });
      }
      cb(null, match.matchingUsername);
    })
  );

  passport.serializeUser(function(username, cb) {
    cb(null, username);
  });

  passport.deserializeUser(function(username, cb) {
    var user = self.authenticate({
      name: username
    }, true);
    cb(null, user);
  });

  var cookieSessionSecret = options.cookieSessionSecret || require('crypto').randomBytes(64).toString('hex');
  app.use(require('connect-flash')());
  app.use(require('body-parser').urlencoded({ extended: true }));
  app.use(require('cookie-session')({
    name     : 'parse_dash',
    secret   : cookieSessionSecret,
    httpOnly : true,
    sameSite : 'lax',
    // Secure needs HTTPS end to end or a proxy that sends X-Forwarded-Proto
    // (with --trustProxy). Enable with PARSE_DASHBOARD_SECURE_COOKIE=true.
    secure   : !!options.secureCookie,
    maxAge   : (24 * 60 * 60 * 1000) // 1 day
  }));
  // passport >= 0.6 calls req.session.regenerate() and save() on login and
  // logout (to stop session fixation). cookie-session stores the session in
  // the signed cookie itself and has neither method, so provide them:
  // regenerate empties the session, save is a no-op because cookie-session
  // writes the cookie when the response is sent.
  app.use(function(req, res, next) {
    var session = req.session;
    if (session && !session.regenerate) {
      // Non-enumerable, so they are neither written to the cookie nor
      // removed when regenerate() empties the session's own keys.
      Object.defineProperty(session, 'regenerate', {
        configurable: true,
        value: function(cb) {
          Object.keys(session).forEach(function(key) { delete session[key]; });
          cb();
        }
      });
      Object.defineProperty(session, 'save', {
        configurable: true,
        value: function(cb) { cb(); }
      });
    }
    next();
  });
  app.use(passport.initialize());
  app.use(passport.session());

  app.post('/login',
    csrf(),
    function(req, res, next) {
      if (isLockedOut(req, Date.now())) {
        return res.status(429).send('Too many failed sign-in attempts. Try again in 15 minutes.');
      }
      passport.authenticate('local', function(err, user, info) {
        if (err) return next(err);
        if (!user) {
          recordFailure(req, Date.now());
          req.flash('error', (info && info.message) || 'Invalid username or password');
          return res.redirect(`${self.mountPath}login`);
        }
        req.logIn(user, function(loginErr) {
          if (loginErr) return next(loginErr);
          clearFailures(req);
          return res.redirect(`${self.mountPath}apps`);
        });
      })(req, res, next);
    }
  );

  app.get('/logout', function(req, res, next){
    req.logout(function(err) {
      if (err) return next(err);
      res.redirect(`${self.mountPath}login`);
    });
  });
}

/**
 * Authenticates the `userToTest`
 *
 * @param {Object} userToTest
 * @returns {Object} Object with `isAuthenticated` and `appsUserHasAccessTo` properties
 */
function authenticate(userToTest, usernameOnly) {
  let appsUserHasAccessTo = null;
  let matchingUsername = null;
  let isReadOnly = false;

  //they provided auth
  let isAuthenticated = userToTest &&
    //there are configured users
    this.validUsers &&
    //the provided auth matches one of the users
    this.validUsers.find(user => {
      let isAuthenticated = false;
      let usernameMatches = userToTest.name == user.user;
      let passwordMatches = false;
      if (!usernameOnly) {
        passwordMatches = this.useEncryptedPasswords
          ? bcrypt.compareSync(String(userToTest.pass || ''), user.pass)
          : safeEqual(String(userToTest.pass || ''), String(user.pass || ''));
      }
      if (usernameMatches && (usernameOnly || passwordMatches)) {
        isAuthenticated = true;
        matchingUsername = user.user;
        // User restricted apps
        appsUserHasAccessTo = user.apps || null;
        isReadOnly = !!user.readOnly; // make it true/false
      }

      return isAuthenticated;
    }) ? true : false;

  return {
    isAuthenticated,
    matchingUsername,
    appsUserHasAccessTo,
    isReadOnly,
  };
}

Authentication.prototype.initialize = initialize;
Authentication.prototype.authenticate = authenticate;

module.exports = Authentication;
