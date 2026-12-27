// What the upload check understands (docs/architecture/11-security-architecture.md, "PDF check"): the keys of the
// PDF standard that describe pages, text, images, links, forms, signatures and tagging. A key that is not here is
// refused, wherever it stands and however it is written: scripts, attached files, media, 3D, launching a program,
// sending a form, XFA and data kept in another file all need a key or a value that is not here.
import { stringValue } from './pdf-lexer.js';

/** @typedef {import('./pdf-lexer.js').Value} Value */

/** @param {string} text */
const words = (text) => new Set(text.trim().split(/\s+/));

const KEYS = words(`
  Type Subtype S Name Metadata Lang ID Version Extends
  Root Info Size Prev XRefStm DocChecksum Index W Length Filter DecodeParms N First Linearized L H O E T P
  Pages Kids Count Parent PageLabels Names Dests Nums Limits ViewerPreferences PageLayout PageMode Outlines
  Threads OpenAction StructTreeRoot MarkInfo OutputIntents OCProperties Perms DSS AcroForm Extensions
  Resources MediaBox CropBox BleedBox TrimBox ArtBox BoxColorInfo Contents Rotate Group Thumb B Dur Trans Annots
  StructParents StructParent PZ SeparationInfo Tabs UserUnit LastModified
  HideToolbar HideMenubar HideWindowUI FitWindow CenterWindow DisplayDocTitle NonFullScreenPageMode Direction ViewArea
  ViewClip PrintArea PrintClip PrintScaling Duplex PickTrayByPDFSize PrintPageRange NumCopies
  Font XObject ExtGState ColorSpace Pattern Shading Properties ProcSet
  BaseFont FirstChar LastChar Widths FontDescriptor Encoding ToUnicode FontBBox FontMatrix CharProcs DescendantFonts
  CIDSystemInfo Registry Ordering Supplement DW DW2 W2 CIDToGIDMap BaseEncoding Differences FontName FontFamily
  FontStretch FontWeight Flags ItalicAngle Ascent Descent Leading CapHeight XHeight StemV StemH AvgWidth MaxWidth
  MissingWidth FontFile FontFile2 FontFile3 CharSet Style Panose FD CIDSet Length1 Length2 Length3 CMapName WMode UseCMap
  Width Height BitsPerComponent ImageMask Mask SMask Decode Interpolate Intent SMaskInData Matte
  Predictor Colors Columns EarlyChange K EndOfLine EncodedByteAlign Rows EndOfBlock BlackIs1 DamagedRowsBeforeError
  ColorTransform JBIG2Globals BBox Matrix FormType OC CS I G BC
  LW LC LJ ML D RI OP op OPM BG BG2 UCR UCR2 TR TR2 HT FL SM SA BM CA ca AIS TK AAPL:AA
  HalftoneType HalftoneName Frequency Angle SpotFunction AccurateScreens TransferFunction
  PatternType PaintType TilingType XStep YStep ShadingType Background AntiAlias Coords Domain Function Extend
  BitsPerCoordinate BitsPerFlag VerticesPerRow FunctionType Range BitsPerSample Order Encode C0 C1 Functions Bounds
  WhitePoint BlackPoint Gamma Alternate Colorants Process Components MixingHints Solidities PrintingOrder DotGain
  OutputCondition OutputConditionIdentifier RegistryName DestOutputProfile
  Rect NM M F AP AS Border C Dest QuadPoints BS Popup RC CreationDate IRT Subj RT IT Open State StateModel DA Q DS CL
  BE RD LE LL LLE IC Vertices InkList Sy MK AC IX IF TP SW FB
  A Next SD URI IsMap Last Title SE R V
  FT TU TM Ff DV RV Opt TI MaxLen Lock Fields DR NeedAppearances SigFlags
  SubFilter Cert ByteRange Reference Changes Location Reason ContactInfo Prop_Build Prop_AuthTime Prop_AuthType
  TransformMethod TransformParams DigestMethod DigestValue DigestLocation Data Action DocMDP
  PubSec App Date PreRelease OS REx TrustedMode NonEFontNoWarn VRI Certs CRLs OCSPs CRL OCSP TU TS
  OCGs Configs Creator BaseState ON OFF ListMode RBGroups Locked Event Category VE Usage CreatorInfo Print PrintState
  View ViewState Export ExportState Zoom min max Language Preferred PageElement User
  St Dm Di SS IDTree ParentTree ParentTreeNextKey RoleMap ClassMap Namespaces NS RoleMapNS Marked UserProperties
  Suspects MCID Pg Obj Stm StmOwn Alt ActualText Attached
  Placement WritingMode BackgroundColor BorderColor BorderStyle BorderThickness Padding Color SpaceBefore SpaceAfter
  StartIndent EndIndent TextIndent TextAlign BlockAlign InlineAlign TBorderStyle TPadding BaselineShift LineHeight
  TextDecorationColor TextDecorationThickness TextDecorationType RubyAlign RubyPosition WarichuAlign WarichuPosition
  GlyphOrientationVertical ColumnCount ColumnGap ColumnWidths ListNumbering RowSpan ColSpan Headers Scope Summary
  Role checked Desc PTEX.FileName PTEX.PageNumber PTEX.InfoDict PTEX.Fullbanner
  RLAFencoding PDFDocEncoding Procsets
`);

const TYPES = words(`
  Catalog Pages Page Font FontDescriptor XObject ExtGState Encoding CMap ObjStm XRef Metadata Annot Action Group Mask
  Pattern Shading Outlines OCG OCMD StructTreeRoot StructElem MCR OBJR Namespace Border OutputIntent PageLabel Halftone
  MarkInfo ViewerPreferences ParentTree Outline Stream Sig DocTimeStamp SigRef TransformParams SigFieldLock DSS VRI Trans Thread Bead FontFamily
`);

const SUBTYPES = words(`
  Image Form Type0 Type1 MMType1 Type3 TrueType CIDFontType0 CIDFontType2 Type1C CIDFontType0C OpenType XML
  Link Widget Text FreeText Highlight Underline StrikeOut Squiggly Square Circle Line Polygon PolyLine Ink Stamp Caret
  Popup Watermark PrinterMark TrapNet DeviceN NChannel Artwork Header Footer Pagination
`);

/** The actions a link, a bookmark or the document may have: go to a page, open an address, turn the page. */
export const ACTIONS = words('GoTo URI Named');
/** Where an action stands. (/A of a structure element holds attributes, which have no /S.) */
export const ACTION_KEYS = words('A OpenAction Next');

/** Dictionaries whose keys are names the producer chose: fonts, images, document information. */
export const LABELS = words(`
  Font XObject ExtGState ColorSpace Pattern Shading Properties CharProcs Colorants Solidities DotGain RoleMap RoleMapNS
  ClassMap Dests Info PTEX.InfoDict Extensions VRI
`);
/** The states of an appearance (/N << /Yes 5 0 R /Off 6 0 R >>): free names for form XObjects only. */
export const STATES = words('N D R');

export const FILTERS = words(`
  FlateDecode LZWDecode ASCII85Decode ASCIIHexDecode RunLengthDecode DCTDecode JPXDecode CCITTFaxDecode JBIG2Decode
`);
const SIGNATURE_HANDLERS = words(
  'Adobe.PPKLite Adobe.PPKMS Entrust.PPKEF CICI.SignIt VeriSign.PPKVS Adobe.PubSec',
);

/** Only to word the answer: names people know as scripts, attached files, media or programs. Nothing is accepted by it. */
const ACTIVE = words('JS JavaScript EF EmbeddedFile EmbeddedFiles FileAttachment Launch RichMedia XFA');
/** @param {string} name */
export const isActive = (name) => ACTIVE.has(name);

/** An address a link may open: the web, mail and phone, or one without a scheme. */
const ADDRESS =
  /^(?:(?:https?|mailto|tel):[\x20-\x7e\x80-\xff]*|[\x21-\x39\x3b-\x7e][\x20-\x39\x3b-\x7e\x80-\xff]*)?$/i;

/** @param {Set<string>} allowed @returns {(v: Value) => string | null} */
const nameIn = (allowed) => (v) => {
  if (v.k !== 'name') return '';
  return allowed.has(v.v) ? null : v.v;
};

/** @type {(v: Value) => string | null} */
const reference = (v) => (v.k === 'ref' ? null : '');

/**
 * Keys whose value is checked as well. Each gives null when it is allowed, or the name to blame ('' for the key).
 * @type {Record<string, (v: Value, buf: Buffer) => string | null>}
 */
const VALUES = {
  Type: nameIn(TYPES),
  Subtype: nameIn(SUBTYPES),
  S: (v) => (v.k !== 'name' || isActive(v.v) ? (v.k === 'name' ? v.v : '') : null),
  // Flags of an annotation or a bookmark. The name of another file is never a number.
  F: (v) => (v.k === 'int' ? null : ''),
  URI: (v, buf) => (v.k === 'string' && ADDRESS.test(stringValue(buf, v)) ? null : ''),
  // Names outside the standard that known producers write, accepted one by one with the value they are given:
  // encodings in the resources of a form (ReportLab, Acrobat), and Matplotlib's spelling of /ProcSet.
  RLAFencoding: reference,
  PDFDocEncoding: reference,
  Procsets: (v) => (v.k === 'array' && v.names ? null : ''),
  Filter: (v) => {
    const names = v.k === 'name' ? [v.v] : v.k === 'array' ? v.names : null;
    if (!names) return '';
    return names.find((n) => !FILTERS.has(n) && !SIGNATURE_HANDLERS.has(n)) ?? null;
  },
};

/** The name that makes an entry unacceptable, or null. @param {string} key @param {Value} value @param {Buffer} buf @returns {string | null} */
export function disallowed(key, value, buf) {
  if (!KEYS.has(key)) return key;
  const blamed = Object.hasOwn(VALUES, key) ? VALUES[key](value, buf) : null;
  return blamed === '' ? key : blamed;
}
