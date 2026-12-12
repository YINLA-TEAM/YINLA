const globals = require("globals");
module.exports = [{
  files: ["**/*.js"],
  languageOptions: { sourceType: "commonjs", globals: globals.node },
  rules: {
    "no-undef": "error", "no-global-assign": "error", "no-redeclare": "error",
    "no-eval": "error", "no-implied-eval": "error", "no-async-promise-executor": "error",
    "no-constant-condition": "error", "no-dupe-keys": "error", "no-dupe-args": "error",
    "no-fallthrough": "error", "no-unreachable": "error", "no-unsafe-finally": "error",
    "no-unused-vars": ["error", { args: "none", caughtErrors: "none", varsIgnorePattern: "^_$" }],
    "no-promise-executor-return": "error", "require-atomic-updates": "error",
  },
}];
