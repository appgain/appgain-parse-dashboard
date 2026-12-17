/*
 * Copyright (c) 2016-present, Parse, LLC
 * All rights reserved.
 *
 * This source code is licensed under the license found in the LICENSE file in
 * the root directory of this source tree.
 */
var configuration = require('./base.config.js');

configuration.entry = {
  dashboard: './dashboard/index.js',
  login: './login/index.js',
  PIG: './parse-interface-guide/index.js',
  quickstart: './quickstart/index.js',
};
configuration.output.path = require('path').resolve('./production/bundles');

// Production mode minifies (Terser), sets process.env.NODE_ENV to
// "production" and orders modules by occurrence.
configuration.mode = 'production';
// The bundles have always been this size; size hints are noise here.
configuration.performance = { hints: false };

configuration.plugins.push(
  function() {
    this.hooks.done.tap('FailOnErrors', function(stats) {
      if (stats.compilation.errors && stats.compilation.errors.length) {
        console.log(stats.compilation.errors);
        process.exit(1);
      }
    });
  }
);

module.exports = configuration;
