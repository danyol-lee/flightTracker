// Site configuration.
export const CONFIG = {
  // Paste your Google Sheet link here. Either works:
  //  1. The normal sheet link, with sharing set to "Anyone with the link can view"
  //     e.g. https://docs.google.com/spreadsheets/d/<ID>/edit#gid=0
  //  2. A "Publish to web" CSV link (File > Share > Publish to web > CSV)
  //     e.g. https://docs.google.com/spreadsheets/d/e/<ID>/pub?output=csv
  // You can also paste a link from the "Connect sheet" button on the page;
  // that one is saved in your browser and takes priority over this value.
  sheetUrl: "https://docs.google.com/spreadsheets/d/1-3fZr6PXuDgTDVGqvkLjqXSaIqmBp2HnNa4JswALjps/edit?usp=sharing",

  // A copy of the sheet bundled with the site. Used when the live sheet can't
  // be reached (some hosts block pages from fetching other sites).
  // Refresh it with: ./scripts/snapshot.sh
  snapshotCsv: "data/flights.csv",

  // Shown when no sheet is connected.
  sampleCsv: "data/sample.csv",

  // Title on the welcome splash.
  welcome: "Welcome to Daniel's Flights",

  // "mi" or "km"
  units: "mi",
};
