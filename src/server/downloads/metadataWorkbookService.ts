import { createZipBuffer, type ZipEntryInput } from "./zipService";

export type MetadataWorkbookVideoRow = {
  videoKey: string;
  videoId: string;
  videoUrl?: string;
  videoTitle: string;
  durationSeconds?: number;
  transcriptLanguage?: string;
  transcriptWords?: number;
  transcriptCharacters?: number;
};

export type MetadataWorkbookDocumentRow = {
  modelId: string;
  videoId: string;
  outputWords?: number;
  documentInputTokens?: number;
  documentOutputTokens?: number;
  documentDurationMs?: number;
};

export type MetadataWorkbookData = {
  videos: MetadataWorkbookVideoRow[];
  documents: MetadataWorkbookDocumentRow[];
};

type CellValue = string | number | undefined;

type SheetDefinition = {
  name: string;
  tableName: string;
  tableId: number;
  headers: string[];
  widths: number[];
  numericColumns: Set<number>;
  rows: CellValue[][];
};

const MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE_REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships";

function validXmlText(value: string) {
  const filtered = Array.from(value.normalize("NFC")).filter((character) => {
    const codePoint = character.codePointAt(0) || 0;
    return codePoint === 0x09
      || codePoint === 0x0a
      || codePoint === 0x0d
      || (codePoint >= 0x20 && codePoint <= 0xd7ff)
      || (codePoint >= 0xe000 && codePoint <= 0xfffd)
      || (codePoint >= 0x10000 && codePoint <= 0x10ffff);
  });
  return filtered.slice(0, 32_767).join("");
}

function escapeXml(value: string) {
  return validXmlText(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function columnName(index: number) {
  let value = index + 1;
  let result = "";
  while (value > 0) {
    value -= 1;
    result = String.fromCharCode(65 + (value % 26)) + result;
    value = Math.floor(value / 26);
  }
  return result;
}

function cellXml(reference: string, value: CellValue, style: number) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${reference}" s="${style}"><v>${value}</v></c>`;
  }
  if (value === undefined || typeof value === "number") return `<c r="${reference}" s="${style}"/>`;
  return `<c r="${reference}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function rowXml(rowNumber: number, values: CellValue[], numericColumns: Set<number>) {
  const blueStripe = rowNumber % 2 === 0;
  const cells = values.map((value, columnIndex) => {
    const numeric = numericColumns.has(columnIndex);
    const style = blueStripe ? (numeric ? 3 : 2) : (numeric ? 5 : 4);
    return cellXml(`${columnName(columnIndex)}${rowNumber}`, value, style);
  }).join("");
  return `<row r="${rowNumber}" ht="20" customHeight="1">${cells}</row>`;
}

function sheetXml(definition: SheetDefinition) {
  const lastColumn = columnName(definition.headers.length - 1);
  const lastRow = Math.max(1, definition.rows.length + 1);
  const headerCells = definition.headers
    .map((header, index) => cellXml(`${columnName(index)}1`, header, 1))
    .join("");
  const rows = definition.rows
    .map((row, index) => rowXml(index + 2, row, definition.numericColumns))
    .join("");
  const columns = definition.widths
    .map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`)
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">
  <dimension ref="A1:${lastColumn}${lastRow}"/>
  <sheetViews>
    <sheetView showGridLines="0" workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
      <selection pane="bottomLeft" activeCell="A2" sqref="A2"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="15"/>
  <cols>${columns}</cols>
  <sheetData><row r="1" ht="32" customHeight="1">${headerCells}</row>${rows}</sheetData>
  <pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>
  <tableParts count="1"><tablePart r:id="rId1"/></tableParts>
</worksheet>`;
}

function tableXml(definition: SheetDefinition) {
  const lastColumn = columnName(definition.headers.length - 1);
  const lastRow = Math.max(1, definition.rows.length + 1);
  const reference = `A1:${lastColumn}${lastRow}`;
  const columns = definition.headers
    .map((header, index) => `<tableColumn id="${index + 1}" name="${escapeXml(header)}"/>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<table xmlns="${MAIN_NS}" id="${definition.tableId}" name="${definition.tableName}" displayName="${definition.tableName}" ref="${reference}" totalsRowShown="0">
  <autoFilter ref="${reference}"/>
  <tableColumns count="${definition.headers.length}">${columns}</tableColumns>
  <tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/>
</table>`;
}

function sheetRelationshipsXml(tableIndex: number) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table${tableIndex}.xml"/>
</Relationships>`;
}

function stylesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${MAIN_NS}">
  <fonts count="2">
    <font><sz val="10"/><color rgb="FF243B53"/><name val="Carlito"/><family val="2"/><scheme val="minor"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Carlito"/><family val="2"/><scheme val="minor"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF16324F"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFB7DEE8"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top/><bottom style="medium"><color rgb="FF102A43"/></bottom><diagonal/></border>
    <border><left/><right/><top/><bottom style="thin"><color rgb="FFD9E2EC"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="6">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="3" fontId="0" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="3" fontId="0" fillId="4" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  <dxfs count="0"/>
  <tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>
</styleSheet>`;
}

function workbookXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">
  <bookViews><workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="12000"/></bookViews>
  <sheets>
    <sheet name="Video" sheetId="1" r:id="rId1"/>
    <sheet name="Doc procesado" sheetId="2" r:id="rId2"/>
  </sheets>
  <calcPr calcId="191029"/>
</workbook>`;
}

function workbookRelationshipsXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;
}

function contentTypesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/tables/table1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>
  <Override PartName="/xl/tables/table2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>`;
}

function rootRelationshipsXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${PACKAGE_REL_NS}">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`;
}

function corePropertiesXml(generatedAt: Date) {
  const isoDate = escapeXml(generatedAt.toISOString());
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>Metadatos de la descarga de CaptionFlow</dc:title>
  <dc:creator>CaptionFlow</dc:creator>
  <cp:lastModifiedBy>CaptionFlow</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">${isoDate}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${isoDate}</dcterms:modified>
</cp:coreProperties>`;
}

function appPropertiesXml() {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
  <Application>CaptionFlow</Application>
  <AppVersion>1.0</AppVersion>
</Properties>`;
}

export function createMetadataWorkbookBuffer(data: MetadataWorkbookData, generatedAt = new Date()) {
  const sheets: SheetDefinition[] = [
    {
      name: "Video",
      tableName: "VideoTable",
      tableId: 1,
      headers: [
        "Videokey",
        "Video id",
        "Video",
        "Video title",
        "Duration seconds",
        "Transcript language",
        "Transcript words",
        "Transcript characters"
      ],
      widths: [18, 18, 38, 42, 16, 20, 16, 18],
      numericColumns: new Set([4, 6, 7]),
      rows: data.videos.map((video) => [
        video.videoKey,
        video.videoId,
        video.videoUrl,
        video.videoTitle,
        video.durationSeconds,
        video.transcriptLanguage,
        video.transcriptWords,
        video.transcriptCharacters
      ])
    },
    {
      name: "Doc procesado",
      tableName: "DocprocesadoTable",
      tableId: 2,
      headers: [
        "Model id",
        "Video id",
        "Output words",
        "Document input tokens",
        "Document output tokens",
        "Document duration ms"
      ],
      widths: [30, 18, 14, 20, 21, 20],
      numericColumns: new Set([2, 3, 4, 5]),
      rows: data.documents.map((document) => [
        document.modelId,
        document.videoId,
        document.outputWords,
        document.documentInputTokens,
        document.documentOutputTokens,
        document.documentDurationMs
      ])
    }
  ];

  const entries: ZipEntryInput[] = [
    { name: "[Content_Types].xml", content: contentTypesXml(), date: generatedAt },
    { name: "_rels/.rels", content: rootRelationshipsXml(), date: generatedAt },
    { name: "docProps/core.xml", content: corePropertiesXml(generatedAt), date: generatedAt },
    { name: "docProps/app.xml", content: appPropertiesXml(), date: generatedAt },
    { name: "xl/workbook.xml", content: workbookXml(), date: generatedAt },
    { name: "xl/_rels/workbook.xml.rels", content: workbookRelationshipsXml(), date: generatedAt },
    { name: "xl/styles.xml", content: stylesXml(), date: generatedAt }
  ];

  for (const [index, sheet] of sheets.entries()) {
    const number = index + 1;
    entries.push(
      { name: `xl/worksheets/sheet${number}.xml`, content: sheetXml(sheet), date: generatedAt },
      { name: `xl/worksheets/_rels/sheet${number}.xml.rels`, content: sheetRelationshipsXml(number), date: generatedAt },
      { name: `xl/tables/table${number}.xml`, content: tableXml(sheet), date: generatedAt }
    );
  }

  return createZipBuffer(entries, generatedAt);
}
