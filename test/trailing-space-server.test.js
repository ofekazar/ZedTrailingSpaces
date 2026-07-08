"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  DocumentState,
  initializeResult,
  scanTrailingWhitespaceTokens,
  semanticTokensEdit,
  semanticTokensData,
  trailingWhitespaceRange,
} = require("../server/trailing-space-server");

test("does not mark indentation or interior whitespace", () => {
  assert.equal(trailingWhitespaceRange("    let value = 1"), null);
  assert.deepEqual(scanTrailingWhitespaceTokens("    let value = 1"), []);
});

test("marks spaces and tabs at line ends", () => {
  assert.deepEqual(scanTrailingWhitespaceTokens("let value = 1  \nnext\t\t"), [
    { line: 0, start: 13, length: 2, tokenType: 0, tokenModifiers: 0 },
    { line: 1, start: 4, length: 2, tokenType: 0, tokenModifiers: 0 },
  ]);
});

test("marks mixed whitespace suffixes", () => {
  assert.deepEqual(scanTrailingWhitespaceTokens("name \t "), [
    { line: 0, start: 4, length: 3, tokenType: 0, tokenModifiers: 0 },
  ]);
});

test("treats whitespace-only lines as trailing whitespace", () => {
  assert.deepEqual(scanTrailingWhitespaceTokens("  \n\t"), [
    { line: 0, start: 0, length: 2, tokenType: 0, tokenModifiers: 0 },
    { line: 1, start: 0, length: 1, tokenType: 0, tokenModifiers: 0 },
  ]);
});

test("handles CRLF without including carriage returns in token length", () => {
  assert.deepEqual(scanTrailingWhitespaceTokens("one  \r\ntwo\t\r\n"), [
    { line: 0, start: 3, length: 2, tokenType: 0, tokenModifiers: 0 },
    { line: 1, start: 3, length: 1, tokenType: 0, tokenModifiers: 0 },
  ]);
});

test("uses UTF-16 columns for LSP positions", () => {
  assert.deepEqual(scanTrailingWhitespaceTokens("a🙂  "), [
    { line: 0, start: 3, length: 2, tokenType: 0, tokenModifiers: 0 },
  ]);
});

test("encodes semantic token deltas", () => {
  assert.deepEqual(semanticTokensData("abc  \nclean\nx\t"), [
    0, 3, 2, 0, 0,
    2, 1, 1, 0, 0,
  ]);
});

test("applies incremental same-line edits", () => {
  const document = new DocumentState("abc\nnext  ");
  document.applyChanges([
    {
      range: {
        start: { line: 0, character: 3 },
        end: { line: 0, character: 3 },
      },
      text: "  ",
    },
  ]);

  assert.deepEqual(document.fullData(), [
    0, 3, 2, 0, 0,
    1, 4, 2, 0, 0,
  ]);
});

test("applies incremental multi-line edits", () => {
  const document = new DocumentState("alpha  \nbeta\t\ngamma");
  document.applyChanges([
    {
      range: {
        start: { line: 0, character: 5 },
        end: { line: 1, character: 4 },
      },
      text: "\nnew\t",
    },
  ]);

  assert.deepEqual(document.fullData(), [
    1, 3, 2, 0, 0,
  ]);
});

test("computes compact semantic token edits", () => {
  assert.deepEqual(semanticTokensEdit(
    [0, 3, 2, 0, 0, 2, 1, 1, 0, 0],
    [0, 3, 3, 0, 0, 2, 1, 1, 0, 0],
  ), {
    start: 2,
    deleteCount: 1,
    data: [3],
  });
  assert.equal(semanticTokensEdit([0, 3, 2, 0, 0], [0, 3, 2, 0, 0]), null);
});

test("advertises full semantic tokens with delta support", () => {
  const result = initializeResult();
  assert.deepEqual(result.capabilities.semanticTokensProvider.full, { delta: true });
  assert.equal(result.capabilities.semanticTokensProvider.range, true);
});
