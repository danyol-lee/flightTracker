// Airport lookup: a built-in table of major airports, with the OpenFlights
// database fetched on demand for any code not listed here.

const BUILTIN = {
  ATL: ["Hartsfield-Jackson Atlanta Intl", "Atlanta", 33.6407, -84.4277],
  LAX: ["Los Angeles Intl", "Los Angeles", 33.9416, -118.4085],
  ORD: ["O'Hare Intl", "Chicago", 41.9742, -87.9073],
  DFW: ["Dallas/Fort Worth Intl", "Dallas", 32.8998, -97.0403],
  DEN: ["Denver Intl", "Denver", 39.8561, -104.6737],
  JFK: ["John F. Kennedy Intl", "New York", 40.6413, -73.7781],
  SFO: ["San Francisco Intl", "San Francisco", 37.6213, -122.379],
  SEA: ["Seattle-Tacoma Intl", "Seattle", 47.4502, -122.3088],
  LAS: ["Harry Reid Intl", "Las Vegas", 36.084, -115.1537],
  MCO: ["Orlando Intl", "Orlando", 28.4312, -81.3081],
  EWR: ["Newark Liberty Intl", "Newark", 40.6895, -74.1745],
  CLT: ["Charlotte Douglas Intl", "Charlotte", 35.2144, -80.9473],
  PHX: ["Phoenix Sky Harbor Intl", "Phoenix", 33.4342, -112.0116],
  IAH: ["George Bush Intercontinental", "Houston", 29.9902, -95.3368],
  MIA: ["Miami Intl", "Miami", 25.7959, -80.287],
  BOS: ["Logan Intl", "Boston", 42.3656, -71.0096],
  MSP: ["Minneapolis-St Paul Intl", "Minneapolis", 44.8848, -93.2223],
  DTW: ["Detroit Metropolitan", "Detroit", 42.2162, -83.3554],
  PHL: ["Philadelphia Intl", "Philadelphia", 39.8744, -75.2424],
  LGA: ["LaGuardia", "New York", 40.7769, -73.874],
  BWI: ["Baltimore/Washington Intl", "Baltimore", 39.1754, -76.6684],
  DCA: ["Ronald Reagan Washington National", "Washington", 38.8512, -77.0402],
  IAD: ["Washington Dulles Intl", "Washington", 38.9531, -77.4565],
  SLC: ["Salt Lake City Intl", "Salt Lake City", 40.7899, -111.9791],
  SAN: ["San Diego Intl", "San Diego", 32.7338, -117.1933],
  TPA: ["Tampa Intl", "Tampa", 27.9755, -82.5332],
  PDX: ["Portland Intl", "Portland", 45.5898, -122.5951],
  HNL: ["Daniel K. Inouye Intl", "Honolulu", 21.3245, -157.9251],
  OGG: ["Kahului", "Maui", 20.8987, -156.4305],
  AUS: ["Austin-Bergstrom Intl", "Austin", 30.1975, -97.6664],
  BNA: ["Nashville Intl", "Nashville", 36.1263, -86.6774],
  MDW: ["Chicago Midway", "Chicago", 41.7868, -87.7522],
  DAL: ["Dallas Love Field", "Dallas", 32.8471, -96.8518],
  HOU: ["William P. Hobby", "Houston", 29.6454, -95.2789],
  OAK: ["Oakland Intl", "Oakland", 37.7126, -122.2197],
  SJC: ["San Jose Intl", "San Jose", 37.3639, -121.9289],
  SMF: ["Sacramento Intl", "Sacramento", 38.6951, -121.5908],
  BUR: ["Hollywood Burbank", "Burbank", 34.1975, -118.3585],
  SNA: ["John Wayne", "Santa Ana", 33.6762, -117.8675],
  ANC: ["Ted Stevens Anchorage Intl", "Anchorage", 61.1743, -149.9963],
  RDU: ["Raleigh-Durham Intl", "Raleigh", 35.8801, -78.788],
  STL: ["St. Louis Lambert Intl", "St. Louis", 38.7499, -90.3748],
  MSY: ["Louis Armstrong New Orleans Intl", "New Orleans", 29.9934, -90.258],
  FLL: ["Fort Lauderdale-Hollywood Intl", "Fort Lauderdale", 26.0742, -80.1506],
  YYZ: ["Toronto Pearson Intl", "Toronto", 43.6777, -79.6248],
  YVR: ["Vancouver Intl", "Vancouver", 49.1967, -123.1815],
  YUL: ["Montréal-Trudeau Intl", "Montréal", 45.4706, -73.7408],
  YYC: ["Calgary Intl", "Calgary", 51.1215, -114.0076],
  MEX: ["Mexico City Intl", "Mexico City", 19.4361, -99.0719],
  CUN: ["Cancún Intl", "Cancún", 21.0365, -86.8771],
  LHR: ["Heathrow", "London", 51.47, -0.4543],
  LGW: ["Gatwick", "London", 51.1537, -0.1821],
  CDG: ["Charles de Gaulle", "Paris", 49.0097, 2.5479],
  AMS: ["Schiphol", "Amsterdam", 52.3105, 4.7683],
  FRA: ["Frankfurt", "Frankfurt", 50.0379, 8.5622],
  MUC: ["Munich", "Munich", 48.3537, 11.775],
  MAD: ["Adolfo Suárez Madrid-Barajas", "Madrid", 40.4983, -3.5676],
  BCN: ["Barcelona-El Prat", "Barcelona", 41.2974, 2.0833],
  FCO: ["Leonardo da Vinci-Fiumicino", "Rome", 41.8003, 12.2389],
  ZRH: ["Zurich", "Zurich", 47.4582, 8.5555],
  GVA: ["Geneva", "Geneva", 46.2381, 6.109],
  VIE: ["Vienna Intl", "Vienna", 48.1103, 16.5697],
  PRG: ["Václav Havel", "Prague", 50.1008, 14.26],
  BRU: ["Brussels", "Brussels", 50.9014, 4.4844],
  CPH: ["Copenhagen", "Copenhagen", 55.618, 12.6508],
  OSL: ["Oslo Gardermoen", "Oslo", 60.1976, 11.1004],
  ARN: ["Stockholm Arlanda", "Stockholm", 59.6498, 17.9238],
  HEL: ["Helsinki-Vantaa", "Helsinki", 60.3172, 24.9633],
  KEF: ["Keflavík Intl", "Reykjavík", 63.985, -22.6056],
  DUB: ["Dublin", "Dublin", 53.4264, -6.2499],
  LIS: ["Humberto Delgado", "Lisbon", 38.7756, -9.1354],
  IST: ["Istanbul", "Istanbul", 41.2753, 28.7519],
  ATH: ["Athens Intl", "Athens", 37.9364, 23.9445],
  CAI: ["Cairo Intl", "Cairo", 30.1219, 31.4056],
  DXB: ["Dubai Intl", "Dubai", 25.2532, 55.3657],
  DOH: ["Hamad Intl", "Doha", 25.2731, 51.6081],
  AUH: ["Abu Dhabi Intl", "Abu Dhabi", 24.433, 54.6511],
  DEL: ["Indira Gandhi Intl", "Delhi", 28.5562, 77.1],
  BOM: ["Chhatrapati Shivaji Maharaj Intl", "Mumbai", 19.0896, 72.8656],
  SIN: ["Changi", "Singapore", 1.3644, 103.9915],
  HKG: ["Hong Kong Intl", "Hong Kong", 22.308, 113.9185],
  ICN: ["Incheon Intl", "Seoul", 37.4602, 126.4407],
  GMP: ["Gimpo Intl", "Seoul", 37.5583, 126.7906],
  NRT: ["Narita Intl", "Tokyo", 35.772, 140.3929],
  HND: ["Haneda", "Tokyo", 35.5494, 139.7798],
  KIX: ["Kansai Intl", "Osaka", 34.432, 135.2304],
  PEK: ["Beijing Capital Intl", "Beijing", 40.0799, 116.6031],
  PVG: ["Shanghai Pudong Intl", "Shanghai", 31.1443, 121.8083],
  TPE: ["Taoyuan Intl", "Taipei", 25.0797, 121.2342],
  BKK: ["Suvarnabhumi", "Bangkok", 13.69, 100.7501],
  KUL: ["Kuala Lumpur Intl", "Kuala Lumpur", 2.7456, 101.7072],
  MNL: ["Ninoy Aquino Intl", "Manila", 14.5086, 121.0194],
  CGK: ["Soekarno-Hatta Intl", "Jakarta", -6.1256, 106.6559],
  SYD: ["Sydney Kingsford Smith", "Sydney", -33.9399, 151.1753],
  MEL: ["Melbourne", "Melbourne", -37.669, 144.841],
  AKL: ["Auckland", "Auckland", -37.0082, 174.785],
  JNB: ["O. R. Tambo Intl", "Johannesburg", -26.1392, 28.246],
  CPT: ["Cape Town Intl", "Cape Town", -33.9715, 18.6021],
  GRU: ["São Paulo/Guarulhos Intl", "São Paulo", -23.4356, -46.4731],
  EZE: ["Ministro Pistarini Intl", "Buenos Aires", -34.8222, -58.5358],
  SCL: ["Arturo Merino Benítez Intl", "Santiago", -33.393, -70.7858],
  BOG: ["El Dorado Intl", "Bogotá", 4.7016, -74.1469],
  LIM: ["Jorge Chávez Intl", "Lima", -12.0219, -77.1143],
};

const OPENFLIGHTS_URL =
  "https://raw.githubusercontent.com/jpatokal/openflights/master/data/airports.dat";

let openFlights = null; // Promise<Map<code, airport>>

function fromBuiltin(code) {
  const a = BUILTIN[code];
  return a && { code, name: a[0], city: a[1], lat: a[2], lon: a[3] };
}

async function loadOpenFlights(parseCSV) {
  if (!openFlights) {
    openFlights = fetch(OPENFLIGHTS_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then((text) => {
        const map = new Map();
        for (const row of parseCSV(text)) {
          const [, name, city, country, iata, icao, lat, lon] = row;
          const rec = { name, city, country, lat: +lat, lon: +lon };
          if (iata && iata !== "\\N") map.set(iata.toUpperCase(), { ...rec, code: iata.toUpperCase() });
          if (icao && icao !== "\\N" && !map.has(icao)) map.set(icao.toUpperCase(), { ...rec, code: iata && iata !== "\\N" ? iata : icao });
        }
        return map;
      })
      .catch((e) => {
        console.warn("Could not load OpenFlights airport database:", e);
        return new Map();
      });
  }
  return openFlights;
}

// Resolve a list of airport codes to { code -> airport | null }.
export async function resolveAirports(codes, parseCSV) {
  const out = {};
  const missing = [];
  for (const c of codes) {
    const a = fromBuiltin(c);
    if (a) out[c] = a;
    else missing.push(c);
  }
  if (missing.length) {
    const db = await loadOpenFlights(parseCSV);
    for (const c of missing) out[c] = db.get(c) || null;
  }
  return out;
}
