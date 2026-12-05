// backend/src/utils/spreadsheet.js

const ExcelJS = require('exceljs');

function splitCsvLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }

  result.push(current);
  return result;
}

function normalizeHeader(header) {
  return String(header || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function parseCsv(text) {
  const lines = String(text)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '');

  if (lines.length === 0) {
    return { headers: [], rows: [] };
  }

  const headers = splitCsvLine(lines[0]).map((header) => header.trim());
  const rows = lines.slice(1).map((line, index) => {
    const values = splitCsvLine(line);
    const row = { __row: index + 2 };
    headers.forEach((header, idx) => {
      row[header] = (values[idx] ?? '').trim();
    });
    return row;
  });

  return { headers, rows };
}

/**
 * Convert any ExcelJS cell value into a plain UTF-8 string.
 * Handles rich text, formulas, hyperlinks, dates, and nested objects
 * so Chinese text never becomes "[object Object]".
 */
function cellToString(value) {
  if (value === null || value === undefined) return '';

  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }

  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  if (Array.isArray(value)) {
    return value.map((part) => cellToString(part)).filter(Boolean).join('').trim();
  }

  if (typeof value === 'object') {
    // Excel rich text: { richText: [ { text: '中文' }, ... ] }
    if (Array.isArray(value.richText)) {
      return value.richText
        .map((part) => {
          if (part == null) return '';
          if (typeof part === 'string') return part;
          if (typeof part === 'object' && part.text != null) return String(part.text);
          return cellToString(part);
        })
        .join('')
        .trim();
    }

    if (value.text !== undefined && value.text !== null) {
      return cellToString(value.text);
    }

    if (value.result !== undefined && value.result !== null) {
      return cellToString(value.result);
    }

    if (value.sharedFormula !== undefined && value.result !== undefined) {
      return cellToString(value.result);
    }

    if (value.error !== undefined) {
      return '';
    }

    for (const key of ['value', 'name', 'label', 'title']) {
      if (value[key] !== undefined && value[key] !== null) {
        return cellToString(value[key]);
      }
    }

    return '';
  }

  return String(value).trim();
}

function readCellDisplay(cell) {
  // Prefer ExcelJS rendered text (works for shared strings / rich text)
  try {
    if (cell && cell.text != null && String(cell.text).trim() !== '') {
      return String(cell.text).trim();
    }
  } catch {
    // some formula cells throw on .text
  }
  return cellToString(cell ? cell.value : null);
}

async function parseExcel(buffer) {
  const workbook = new ExcelJS.Workbook();

  // Workbooks with images/charts can throw:
  //   Cannot read properties of undefined (reading 'anchors')
  // Try a normal load first; on that specific failure, retry ignoring drawings.
  try {
    await workbook.xlsx.load(buffer);
  } catch (err) {
    const message = err && err.message ? String(err.message) : '';
    const isAnchorError =
      message.includes("reading 'anchors'") ||
      message.includes('reading "anchors"') ||
      message.includes('anchors');

    if (!isAnchorError) {
      throw err;
    }

    // Second attempt: strip drawing-related XML nodes before parse
    // by using the lower-level options when available.
    const workbook2 = new ExcelJS.Workbook();
    try {
      await workbook2.xlsx.load(buffer, {
        ignoreNodes: [
          'drawing',
          'drawingCompatibility',
          'legacyDrawing',
          'picture',
          'anchor',
          'twoCellAnchor',
          'oneCellAnchor',
          'absoluteAnchor',
        ],
      });
      return extractSheetRows(workbook2);
    } catch (err2) {
      const e = new Error(
        'Could not read this Excel file (it may contain images/charts that ExcelJS cannot parse). ' +
          'Save the sheet as CSV (UTF-8) or remove images and try again. ' +
          `Details: ${message}`
      );
      e.cause = err2;
      throw e;
    }
  }

  return extractSheetRows(workbook);
}

function extractSheetRows(workbook) {
  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    return { headers: [], rows: [] };
  }

  const headerRow = worksheet.getRow(1);
  const headers = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber - 1] = readCellDisplay(cell);
  });

  const cleanHeaders = headers.filter((h) => h && h.length > 0);
  if (cleanHeaders.length === 0) {
    return { headers: [], rows: [] };
  }

  const rows = [];
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;

    const item = { __row: rowNumber };
    let hasAnyValue = false;

    cleanHeaders.forEach((header, idx) => {
      const cell = row.getCell(idx + 1);
      const value = readCellDisplay(cell);
      item[header] = value;
      if (value !== '') hasAnyValue = true;
    });

    if (hasAnyValue) {
      rows.push(item);
    }
  });

  return { headers: cleanHeaders, rows };
}

async function parseSpreadsheet(buffer, originalName = 'upload.csv') {
  const filename = String(originalName).toLowerCase();

  if (filename.endsWith('.csv') || filename.endsWith('.txt')) {
    return parseCsv(buffer.toString('utf8'));
  }

  return parseExcel(buffer);
}

function getField(row, aliases) {
  const map = {};
  Object.keys(row).forEach((key) => {
    if (key === '__row') return;
    map[normalizeHeader(key)] = row[key];
  });

  for (const alias of aliases) {
    const value = map[normalizeHeader(alias)];
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      const text =
        typeof value === 'object' ? cellToString(value) : String(value).trim();
      if (text && text !== '[object Object]') return text;
    }
  }

  return '';
}

module.exports = {
  splitCsvLine,
  normalizeHeader,
  parseCsv,
  parseSpreadsheet,
  getField,
  cellToString,
};