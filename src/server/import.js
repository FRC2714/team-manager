// One-time import of the existing team roster into People and Households.
// Runs inside Apps Script as manager@, so roster data never leaves Google.
// Step 1: run rosterPreview() from the editor. It logs ONLY each tab's name, header row and row count
// (no member data), so the column mapping for the import can be written to match.

var ROSTER_SOURCE_ID = '1SJRR8zUFRIXzt5wJZUK_KjojLstJ3lngbfF-Dr9QtXA';

function rosterPreview() {
  var ss = SpreadsheetApp.openById(ROSTER_SOURCE_ID);
  ss.getSheets().forEach(function (sh) {
    var lastCol = sh.getLastColumn();
    var headers = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0] : [];
    console.log('Tab "' + sh.getName() + '": ' + Math.max(0, sh.getLastRow() - 1) + ' data rows');
    console.log('Headers: ' + JSON.stringify(headers));
  });
}
