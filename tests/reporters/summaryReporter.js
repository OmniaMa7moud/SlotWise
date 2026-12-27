// Custom Jest reporter used by `npm test`.
// Prints: suite results, then every test (passed first, failed last) and the totals.
// Failure details are intentionally left out; run `npm run test:details` to see them.
const path = require("path");

const useColor = !process.env.NO_COLOR && (process.stdout.isTTY || process.env.FORCE_COLOR);
const paint = (code) => (text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : text);

const green = paint("32");
const red = paint("31");
const yellow = paint("33");
const dim = paint("2");
const bold = paint("1");
const PASS = paint("1;7;32")(" PASS ");
const FAIL = paint("1;7;31")(" FAIL ");

class SummaryReporter {
  constructor(globalConfig) {
    this.globalConfig = globalConfig;
  }

  onRunComplete(_contexts, results) {
    const out = [];
    const suites = [...results.testResults]
      .map((suite) => ({
        suite,
        name: path.relative(this.globalConfig.rootDir, suite.testFilePath).split(path.sep).join("/"),
        failed: suite.numFailingTests > 0 || Boolean(suite.testExecError),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    // 1) Suites: passed first, then failed
    out.push("", bold("Test suites"));
    suites.filter((s) => !s.failed).forEach((s) => out.push(`${PASS} ${s.name}`));
    suites.filter((s) => s.failed).forEach((s) => out.push(`${FAIL} ${s.name}`));

    // 2) Tests: passed first, then failed
    const tests = suites.flatMap(({ suite, name }) =>
      suite.testResults.map((t) => ({ file: path.basename(name), status: t.status, title: t.fullName })),
    );
    const line = (badge, t) => `${badge} ${dim(`[${t.file}]`)} ${t.title}`;

    out.push("", bold("Tests"));
    tests.filter((t) => t.status === "passed").forEach((t) => out.push(line(PASS, t)));
    tests.filter((t) => t.status === "failed").forEach((t) => out.push(line(FAIL, t)));

    // 3) Totals (same shape as Jest's default summary)
    const count = (failed, passed, other, total, otherLabel) =>
      [
        failed && red(bold(`${failed} failed`)),
        other && yellow(bold(`${other} ${otherLabel}`)),
        passed && green(bold(`${passed} passed`)),
        `${total} total`,
      ]
        .filter(Boolean)
        .join(", ");

    const skipped = results.numPendingTests + results.numTodoTests;
    const seconds = ((Date.now() - results.startTime) / 1000).toFixed(2);

    out.push(
      "",
      `${bold("Test Suites:")} ${count(results.numFailedTestSuites, results.numPassedTestSuites, 0, results.numTotalTestSuites)}`,
      `${bold("Tests:")}       ${count(results.numFailedTests, results.numPassedTests, skipped, results.numTotalTests, "skipped")}`,
      `${bold("Time:")}        ${seconds} s`,
      "",
    );

    process.stdout.write(out.join("\n"));
  }
}

module.exports = SummaryReporter;
