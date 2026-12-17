/*
 * Copyright (c) 2016-present, Parse, LLC
 * All rights reserved.
 *
 * This source code is licensed under the license found in the LICENSE file in
 * the root directory of this source tree.
 */
//This file should be imported by another config file, like build.config.js

var path = require('path');
var SvgPrepPlugin = require('./plugins/svg-prep');

// pulls in package.json and gets version
var webpack = require('webpack');
var fs = require('fs');
var json = JSON.parse(fs.readFileSync('package.json', 'utf8'));
var version = json.version;

module.exports = {
  mode: 'development',
  context: path.join(__dirname, '../src'),
  output: {
    filename: '[name].bundle.js',
    publicPath: 'bundles/'
  },
  resolve: {
    modules: [__dirname,path.join(__dirname, '../src'), path.join(__dirname, '../node_modules')]
  },
  resolveLoader: {
    modules: [path.join(__dirname, '../node_modules')]
  },
  module: {
    rules: [
      {
        test: /\.js$/,
        exclude: /node_modules/,
        use: {
          loader: 'babel-loader',
          options: {
            plugins: ['transform-decorators-legacy', 'transform-object-rest-spread', 'transform-regenerator', 'transform-runtime'],
            presets: ['react', 'env'] 
          }
        },
      }, {
        test: /\.scss$/,
        use: [
          'style-loader',
          'css-loader?modules&localIdentName=[local]__[hash:base64:5]',
          {
            loader: 'sass-loader',
            options: {
              implementation: require('sass'),
              includePaths: [path.resolve(__dirname, '../src')],
              // Dart Sass flags these old-style constructs on every file.
              // They still compile with the pinned sass version; silence
              // them so real errors stay visible in the build output.
              silenceDeprecations: ['legacy-js-api', 'import', 'slash-div', 'color-functions', 'global-builtin'],
            }
          }
        ]
      }, {
        test: /\.css$/,
        use: [ 'style-loader', 'css-loader' ]
      }, {
        test: /\.png$/,
        use: { loader: 'file-loader?name=img/[hash].[ext]' }
      }, {
        test: /\.jpg$/,
        use: { loader: 'file-loader?name=img/[hash].[ext]' }
      }
    ]
  },
  plugins: [
    new SvgPrepPlugin({
      source: path.join(__dirname,'../src', 'icons')
    }),
    new webpack.DefinePlugin({
      'process.env': {
        'version' : JSON.stringify(version)
      }
    })
  ]
};
