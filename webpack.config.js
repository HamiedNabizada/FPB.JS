const CopyWebpackPlugin = require('copy-webpack-plugin');
const { BundleAnalyzerPlugin } = require('webpack-bundle-analyzer');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const fs = require('fs');
const path = require('path');
const aliases = require('./build/aliases');

// dist/css lies outside dist/web, so `output.clean` does not reach it: a CSS
// file deleted from app/ stayed there and went into the npm package and the
// plugin (stability round after 031). A build empties it first; the dev
// server (watch mode) does not run this hook.
const cleanCss = {
  apply(compiler) {
    compiler.hooks.beforeRun.tap('CleanDistCss', () => {
      fs.rmSync(path.join(__dirname, 'dist', 'css'), { recursive: true, force: true });
    });
  }
};

// The service worker of the web app (041): app/sw.js with the files of this
// build and a version, as dist/web/sw.js. Only the two style sheets the page
// links come from dist/css; the others there are for library hosts, and one
// file missing on a server would stop the whole cache.
const OfflineFiles = {
  apply(compiler) {
    const { Compilation, sources } = compiler.webpack;
    compiler.hooks.thisCompilation.tap('OfflineFiles', (compilation) => {
      compilation.hooks.processAssets.tap({ name: 'OfflineFiles', stage: Compilation.PROCESS_ASSETS_STAGE_REPORT }, (assets) => {
        const files = Object.keys(assets)
          .filter((name) => !/\.map$/.test(name) && name !== 'sw.js' && !/LICENSE/.test(name))
          .filter((name) => !name.startsWith('../') || name === '../css/fpbjs.css' || name === '../css/dark-mode.css')
          .sort();
        const template = fs.readFileSync(path.join(__dirname, 'app', 'sw.js'), 'utf8');
        const source = template
          .replace("'__FPBJS_VERSION__'", JSON.stringify(compilation.hash))
          .replace('__FPBJS_FILES__', JSON.stringify(files, null, 2));
        compilation.emitAsset('sw.js', new sources.RawSource(source));
      });
    });
  }
};

module.exports = (env, argv) => {
  const isProduction = argv.mode === 'production';
  const shouldAnalyze = argv.analyze;
  // `--env coverage`: instrument app and API for the E2E coverage run
  // (playwright.coverage.config.js); never in a normal build
  const withCoverage = Boolean(env && env.coverage);

  return {
    entry: {
      bundle: ['./app/app.js']
    },
    resolve: {
      alias: aliases
    },
    output: {
      path: path.join(__dirname, 'dist/web'),
      filename: isProduction ? '[name].[contenthash].js' : '[name].js',
      chunkFilename: isProduction ? '[name].[contenthash].chunk.js' : '[name].chunk.js',
      clean: true
    },
    module: {
      rules: [
        {
          test: /\.js$/,
          exclude: /node_modules/,
          use: {
            loader: 'babel-loader',
            options: {
              presets: ['@babel/preset-env', '@babel/preset-react'],
              plugins: withCoverage ? [['istanbul', { include: ['app/**', 'src/**'] }]] : []
            }
          }
        },
        {
          test: /\.css$/,
          use: [
            'style-loader',
            'css-loader'
          ]
        },
        {
          test: /\.fpbjs$/,
          type: 'asset/source'
        },
        {
          test: /\.(png|jpe?g|gif|svg|eot|ttf|woff|woff2)$/,
          type: 'asset/resource',
          generator: {
            filename: 'static/media/[name].[hash:8][ext]'
          }
        }
      ]
    },
    optimization: {
      moduleIds: 'deterministic',
      runtimeChunk: 'single',
      splitChunks: {
        cacheGroups: {
          vendor: {
            test: /[\\/]node_modules[\\/]/,
            name: 'vendors',
            chunks: 'all',
          },
          diagrams: {
            test: /[\\/]node_modules[\\/](diagram-js|moddle|ids)[\\/]/,
            name: 'diagrams',
            chunks: 'all',
            priority: 10,
          },
          // The AutomationML engine loads with the first AML import or export
          // (feature 028); without this group it went into vendors, which
          // every page loads at the start
          amlEngine: {
            test: /[\\/]node_modules[\\/](amlengine-js|fflate)[\\/]/,
            name: 'aml-engine',
            chunks: 'async',
            priority: 30,
            enforce: true,
          }
        }
      }
    },
    plugins: [
      cleanCss,
      new HtmlWebpackPlugin({
        template: './app/index.html',
        filename: 'index.html',
        inject: 'body'
      }),
      new CopyWebpackPlugin({
        patterns: [
          { from: 'css/fpbjs.css', context: 'app', to: '../css/fpbjs.css' },
          { from: 'css/dark-mode.css', context: 'app', to: '../css/dark-mode.css' },
          { from: 'fpb/**/*.css', context: 'app', to: '../css/' },
          { from: 'favicon.*', context: 'app', to: '.' },
          // installable app (041): manifest and icons
          { from: 'manifest.webmanifest', context: 'app', to: '.' },
          { from: 'icons/*', context: 'app', to: '.' },
          // the example models of the start card (016e D3); files of the web
          // app only, never in the bundle of the library (T9)
          { from: 'examples/*', context: 'app', to: '.' },
          // third-party notices of the AML engine chunk (feature 028)
          { from: 'NOTICE', to: '.' }
        ]
      }),
      // offline only in a build: a service worker would keep the files of
      // the dev server and hide every change (041)
      ...(isProduction ? [OfflineFiles] : []),
      ...(shouldAnalyze ? [new BundleAnalyzerPlugin()] : [])
    ],
    mode: isProduction ? 'production' : 'development',
    devtool: isProduction ? 'source-map' : 'eval-source-map',
    devServer: {
      static: [
        {
          directory: path.join(__dirname, 'dist/web'),
          publicPath: '/'
        },
        {
          directory: path.join(__dirname, 'app/css'),
          publicPath: '/css'
        }
      ],
      compress: true,
      port: 3001,
      open: !withCoverage
    }
  };
};
