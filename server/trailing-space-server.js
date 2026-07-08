"use strict";

const TOKEN_TYPES = ["trailingWhitespace"];
const TOKEN_MODIFIERS = [];
const TEXT_DOCUMENT_SYNC_INCREMENTAL = 2;
const MAX_STORED_RESULTS = 5;

function splitLines(text) {
  return text.split(/\r\n|\n|\r/);
}

function trailingWhitespaceRange(line) {
  let start = line.length;

  while (start > 0) {
    const code = line.charCodeAt(start - 1);
    if (code !== 0x20 && code !== 0x09) {
      break;
    }
    start -= 1;
  }

  if (start === line.length) {
    return null;
  }

  return {
    start,
    length: line.length - start,
  };
}

function tokenForLine(lineIndex, line) {
  const range = tokenRangeForLine(line);
  if (!range) {
    return null;
  }

  return {
    line: lineIndex,
    ...range,
  };
}

function tokenRangeForLine(line) {
  const range = trailingWhitespaceRange(line);
  if (!range || range.length === 0) {
    return null;
  }

  return {
    start: range.start,
    length: range.length,
    tokenType: 0,
    tokenModifiers: 0,
  };
}

function scanTrailingWhitespaceTokens(text, options = {}) {
  const lines = splitLines(text);
  const startLine = Math.max(0, options.startLine ?? 0);
  const endLine = Math.min(lines.length, options.endLine ?? lines.length);
  const tokens = [];

  for (let lineIndex = startLine; lineIndex < endLine; lineIndex += 1) {
    const token = tokenForLine(lineIndex, lines[lineIndex]);
    if (token) {
      tokens.push(token);
    }
  }

  return tokens;
}

function encodeSemanticTokens(tokens) {
  const data = [];
  let previousLine = 0;
  let previousStart = 0;

  for (const token of tokens) {
    const isFirst = data.length === 0;
    const deltaLine = isFirst ? token.line : token.line - previousLine;
    const deltaStart = isFirst || deltaLine !== 0 ? token.start : token.start - previousStart;

    data.push(deltaLine, deltaStart, token.length, token.tokenType, token.tokenModifiers);

    previousLine = token.line;
    previousStart = token.start;
  }

  return data;
}

function encodeLineTokens(lineTokens, startLine = 0, endLine = lineTokens.length) {
  const data = [];
  let previousLine = 0;
  let previousStart = 0;
  let hasPrevious = false;

  for (let lineIndex = startLine; lineIndex < endLine; lineIndex += 1) {
    const token = lineTokens[lineIndex];
    if (!token) {
      continue;
    }

    const deltaLine = hasPrevious ? lineIndex - previousLine : lineIndex;
    const deltaStart = hasPrevious && deltaLine === 0 ? token.start - previousStart : token.start;

    data.push(deltaLine, deltaStart, token.length, token.tokenType, token.tokenModifiers);

    hasPrevious = true;
    previousLine = lineIndex;
    previousStart = token.start;
  }

  return data;
}

function semanticTokensData(text, options = {}) {
  return encodeSemanticTokens(scanTrailingWhitespaceTokens(text, options));
}

function semanticTokensEdit(previousData, nextData) {
  let start = 0;
  while (
    start < previousData.length &&
    start < nextData.length &&
    previousData[start] === nextData[start]
  ) {
    start += 1;
  }

  let previousEnd = previousData.length;
  let nextEnd = nextData.length;
  while (
    previousEnd > start &&
    nextEnd > start &&
    previousData[previousEnd - 1] === nextData[nextEnd - 1]
  ) {
    previousEnd -= 1;
    nextEnd -= 1;
  }

  if (start === previousData.length && start === nextData.length) {
    return null;
  }

  return {
    start,
    deleteCount: previousEnd - start,
    data: nextData.slice(start, nextEnd),
  };
}

function initializeResult() {
  return {
    capabilities: {
      positionEncoding: "utf-16",
      textDocumentSync: TEXT_DOCUMENT_SYNC_INCREMENTAL,
      semanticTokensProvider: {
        legend: {
          tokenTypes: TOKEN_TYPES,
          tokenModifiers: TOKEN_MODIFIERS,
        },
        full: {
          delta: true,
        },
        range: true,
      },
    },
    serverInfo: {
      name: "Trailing Space Highlighter",
      version: "0.0.1",
    },
  };
}

class DocumentState {
  constructor(text, version = null) {
    this.version = version;
    this.resultSequence = 0;
    this.results = new Map();
    this.resultOrder = [];
    this.setText(text);
  }

  setText(text) {
    this.lines = splitLines(text);
    this.lineTokens = this.lines.map(tokenRangeForLine);
    this.cachedData = null;
  }

  applyChanges(changes, version = null) {
    this.version = version;

    for (const change of changes) {
      if (!change.range) {
        this.setText(change.text);
      } else {
        this.applyIncrementalChange(change);
      }
    }

    this.cachedData = null;
  }

  applyIncrementalChange(change) {
    const range = change.range;
    const replacementLines = splitLines(change.text);
    const firstLine = range.start.line;
    const lastLine = range.end.line;
    const removedLineCount = lastLine - firstLine + 1;
    const before = this.lines[firstLine].slice(0, range.start.character);
    const after = this.lines[lastLine].slice(range.end.character);

    replacementLines[0] = before + replacementLines[0];
    replacementLines[replacementLines.length - 1] =
      replacementLines[replacementLines.length - 1] + after;

    this.lines.splice(firstLine, removedLineCount, ...replacementLines);
    this.lineTokens.splice(firstLine, removedLineCount, ...replacementLines.map(tokenRangeForLine));
  }

  fullData() {
    if (!this.cachedData) {
      this.cachedData = encodeLineTokens(this.lineTokens);
    }

    return this.cachedData;
  }

  rangeData(range) {
    const startLine = Math.max(0, range.start.line);
    const endLine = Math.min(this.lines.length, range.end.line + 1);
    return encodeLineTokens(this.lineTokens, startLine, endLine);
  }

  nextResultId() {
    this.resultSequence += 1;
    return String(this.resultSequence);
  }

  storeResult(resultId, data) {
    this.results.set(resultId, data);
    this.resultOrder.push(resultId);

    while (this.resultOrder.length > MAX_STORED_RESULTS) {
      const staleId = this.resultOrder.shift();
      this.results.delete(staleId);
    }
  }

  fullTokens() {
    const data = this.fullData();
    const resultId = this.nextResultId();
    this.storeResult(resultId, data);

    return {
      resultId,
      data,
    };
  }

  deltaTokens(previousResultId) {
    const previousData = this.results.get(previousResultId);
    const nextData = this.fullData();
    const resultId = this.nextResultId();
    this.storeResult(resultId, nextData);

    if (!previousData) {
      return {
        resultId,
        data: nextData,
      };
    }

    const edit = semanticTokensEdit(previousData, nextData);
    return {
      resultId,
      edits: edit ? [edit] : [],
    };
  }
}

class TrailingSpaceLanguageServer {
  constructor(input, output) {
    this.input = input;
    this.output = output;
    this.documents = new Map();
    this.buffer = Buffer.alloc(0);
    this.shutdownRequested = false;
  }

  start() {
    this.input.on("data", (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.readMessages();
    });
  }

  readMessages() {
    while (true) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) {
        return;
      }

      const header = this.buffer.subarray(0, headerEnd).toString("ascii");
      const contentLengthMatch = /Content-Length:\s*(\d+)/i.exec(header);
      if (!contentLengthMatch) {
        this.buffer = this.buffer.subarray(headerEnd + 4);
        continue;
      }

      const contentLength = Number(contentLengthMatch[1]);
      const messageStart = headerEnd + 4;
      const messageEnd = messageStart + contentLength;

      if (this.buffer.length < messageEnd) {
        return;
      }

      const body = this.buffer.subarray(messageStart, messageEnd).toString("utf8");
      this.buffer = this.buffer.subarray(messageEnd);

      this.handleMessage(JSON.parse(body));
    }
  }

  handleMessage(message) {
    if (message.method) {
      if (Object.prototype.hasOwnProperty.call(message, "id")) {
        this.handleRequest(message);
      } else {
        this.handleNotification(message);
      }
    }
  }

  handleRequest(message) {
    switch (message.method) {
      case "initialize":
        this.sendResponse(message.id, initializeResult());
        break;

      case "textDocument/semanticTokens/full":
        this.sendResponse(message.id, this.semanticTokensForDocument(message.params.textDocument.uri));
        break;

      case "textDocument/semanticTokens/full/delta":
        this.sendResponse(message.id, this.semanticTokensDeltaForDocument(message.params));
        break;

      case "textDocument/semanticTokens/range":
        this.sendResponse(message.id, this.semanticTokensForRange(message.params));
        break;

      case "shutdown":
        this.shutdownRequested = true;
        this.sendResponse(message.id, null);
        break;

      default:
        this.sendResponse(message.id, null);
        break;
    }
  }

  handleNotification(message) {
    switch (message.method) {
      case "textDocument/didOpen":
        this.documents.set(
          message.params.textDocument.uri,
          new DocumentState(message.params.textDocument.text, message.params.textDocument.version),
        );
        break;

      case "textDocument/didChange": {
        const uri = message.params.textDocument.uri;
        const document = this.documents.get(uri);
        if (document) {
          document.applyChanges(message.params.contentChanges, message.params.textDocument.version);
        }
        break;
      }

      case "textDocument/didClose":
        this.documents.delete(message.params.textDocument.uri);
        break;

      case "exit":
        process.exit(this.shutdownRequested ? 0 : 1);
        break;

      default:
        break;
    }
  }

  semanticTokensForDocument(uri) {
    return this.documents.get(uri)?.fullTokens() ?? { data: [] };
  }

  semanticTokensDeltaForDocument(params) {
    return this.documents.get(params.textDocument.uri)?.deltaTokens(params.previousResultId) ?? {
      data: [],
    };
  }

  semanticTokensForRange(params) {
    return {
      data: this.documents.get(params.textDocument.uri)?.rangeData(params.range) ?? [],
    };
  }

  sendResponse(id, result) {
    this.write({
      jsonrpc: "2.0",
      id,
      result,
    });
  }

  write(message) {
    const body = JSON.stringify(message);
    const header = `Content-Length: ${Buffer.byteLength(body, "utf8")}\r\n\r\n`;
    this.output.write(header + body);
  }
}

if (require.main === module) {
  const server = new TrailingSpaceLanguageServer(process.stdin, process.stdout);
  server.start();
}

module.exports = {
  TOKEN_TYPES,
  TOKEN_MODIFIERS,
  DocumentState,
  splitLines,
  trailingWhitespaceRange,
  scanTrailingWhitespaceTokens,
  encodeSemanticTokens,
  encodeLineTokens,
  initializeResult,
  semanticTokensData,
  semanticTokensEdit,
  TrailingSpaceLanguageServer,
};
