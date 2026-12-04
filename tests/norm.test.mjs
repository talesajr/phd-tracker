import test, { describe } from "node:test";
import assert from "node:assert/strict";

import { DRIVE_SEARCH, LISTS } from "../js/config.js";
import {
  coordNum,
  coordPar,
  detectDelim,
  hojeLocal,
  italico,
  nextCollCode,
  normCell,
  normRecordCoords,
  numOk,
  parseCSV,
  photoUrl,
  segItalico,
  toCoord,
  toISODate,
  utf8Bytes,
  validarBackup,
} from "../js/norm.js";

describe("Coordinate parsing & safety", () => {
  test("toCoord parses pt-BR decimal commas and plain decimals", () => {
    assert.equal(toCoord("-3,0045"), "-3.0045");
    assert.equal(toCoord("-59,9750"), "-59.975");
    assert.equal(toCoord(" 2,958 "), "2.958");
    assert.equal(toCoord("+0,125"), "0.125");
    assert.equal(toCoord(".5"), "0.5");
    assert.equal(toCoord("-2.958000"), "-2.958");
  });

  test("toCoord parses DMS with hemispheres (N/S/E/W and pt-BR L/O) and explicit hemi arg", () => {
    assert.equal(toCoord(`0°40'12" S`), "-0.67");
    assert.equal(toCoord(`2°55'47.2" S`), "-2.929778");
    assert.equal(toCoord(`59°58'30" W`), "-59.975");
    assert.equal(toCoord(`59°58'30" O`), "-59.975");
    assert.equal(toCoord(`1°30'00" N`), "1.5");
    assert.equal(toCoord(`60°00'00" L`), "60");
    assert.equal(toCoord(`0°40'12"`, "S"), "-0.67");
    assert.equal(toCoord(`2º30'18,0" S`), "-2.505");
  });

  test("toCoord handles Equator negative-zero DMS (-0° 30' -> -0.5) and exact zero", () => {
    assert.equal(toCoord(`-0° 30'`), "-0.5");
    assert.equal(toCoord(`-0° 00' 36"`), "-0.01");
    assert.equal(toCoord(`-0° 40' 12"`), "-0.67");
    assert.equal(toCoord(`0° 00' 00" S`), "0");
    assert.equal(toCoord(`-0° 00' 00"`), "0");
  });

  test("toCoord guards against double-negative sign inversion (-3,0045 S stays negative)", () => {
    assert.equal(toCoord("-3,0045 S"), "-3.0045");
    assert.equal(toCoord("-59.975 W"), "-59.975");
    assert.equal(toCoord("-59,975 O"), "-59.975");
    assert.equal(toCoord("-3.5", "S"), "-3.5");
    assert.equal(toCoord(`-2° 30' S`), "-2.5");
    assert.equal(toCoord(`-0° 30' S`), "-0.5");
  });

  test("toCoord rejects trailing junk, malformed numbers, and blanks", () => {
    assert.equal(toCoord("-3.0045abc"), "");
    assert.equal(toCoord("-3.0045 extra"), "");
    assert.equal(toCoord("abc"), "");
    assert.equal(toCoord("12.34.56"), "");
    assert.equal(toCoord("--3.5"), "");
    assert.equal(toCoord("3°40'12\" S junk"), "");
    assert.equal(toCoord(""), "");
    assert.equal(toCoord("   "), "");
    assert.equal(toCoord("NA"), "");
    assert.equal(toCoord("-"), "");
    assert.equal(toCoord(null), "");
    assert.equal(toCoord(undefined), "");
  });

  test("numOk accepts finite plain numbers and rejects pt-BR commas, junk, booleans, and non-finite values", () => {
    assert.equal(numOk(-3.0045), true);
    assert.equal(numOk("-3.0045"), true);
    assert.equal(numOk("0"), true);
    assert.equal(numOk("+59.975"), true);
    assert.equal(numOk(".25"), true);
    assert.equal(numOk(" 42 "), true);

    assert.equal(numOk("-3,0045"), false);
    assert.equal(numOk("-3.0045 S"), false);
    assert.equal(numOk("-3.0045abc"), false);
    assert.equal(numOk("12.34.56"), false);
    assert.equal(numOk("1e5"), false);
    assert.equal(numOk(""), false);
    assert.equal(numOk("   "), false);
    assert.equal(numOk(null), false);
    assert.equal(numOk(undefined), false);
    assert.equal(numOk(true), false);
    assert.equal(numOk(false), false);
    assert.equal(numOk(NaN), false);
    assert.equal(numOk(Infinity), false);
    assert.equal(numOk(-Infinity), false);
  });

  test("coordNum & coordPar normalize valid coordinates and reject out-of-range or invalid pairs", () => {
    assert.equal(coordNum("-3,0045"), -3.0045);
    assert.equal(Number.isNaN(coordNum("lixo")), true);

    assert.deepEqual(coordPar(-2.958, -59.932), [-2.958, -59.932]);
    assert.deepEqual(coordPar("-3,0045", "-59,9750"), [-3.0045, -59.975]);
    assert.deepEqual(coordPar(`0°40'12" S`, `59°58'30" W`), [-0.67, -59.975]);
    assert.deepEqual(coordPar(90, 180), [90, 180]);
    assert.deepEqual(coordPar(-90, -180), [-90, -180]);
    assert.deepEqual(coordPar(0, 0), [0, 0]);

    assert.equal(coordPar(90.0001, -60), null);
    assert.equal(coordPar(-91, -60), null);
    assert.equal(coordPar(-3, -180.0001), null);
    assert.equal(coordPar(-3, 181), null);
    assert.equal(coordPar("", "-60"), null);
    assert.equal(coordPar("-3.5abc", "-60"), null);
    assert.equal(coordPar(null, null), null);
  });

  test("normRecordCoords normalizes lat/lon and conditionally gpsAcc without mutating input", () => {
    const rawMine = {
      code: "TAJ105",
      lat: "-3,0045 S",
      lon: `59°58'30" W`,
      gpsAcc: "4,56 m",
      locality: "Ducke",
    };
    const outMine = normRecordCoords(rawMine, true);
    assert.notEqual(outMine, rawMine);
    assert.equal(rawMine.lat, "-3,0045 S"); // original not mutated
    assert.equal(outMine.lat, "-3.0045");
    assert.equal(outMine.lon, "-59.975");
    assert.equal(outMine.gpsAcc, "4.6");
    assert.equal(outMine.locality, "Ducke");

    const rawExternal = { lat: `-0° 30'`, lon: "-67,089", gpsAcc: "4,56 m" };
    const outExternal = normRecordCoords(rawExternal, false);
    assert.equal(outExternal.lat, "-0.5");
    assert.equal(outExternal.lon, "-67.089");
    assert.equal(outExternal.gpsAcc, "4,56 m");

    const noCoords = normRecordCoords({ code: "TAJ106" }, true);
    assert.equal("lat" in noCoords, false);
    assert.equal("lon" in noCoords, false);
    assert.equal("gpsAcc" in noCoords, false);
  });

  test("normCell handles coord and numeric fields consistently", () => {
    assert.equal(normCell({ norm: "coord" }, "-3,0045"), "-3.0045");
    assert.equal(normCell({ norm: "num" }, "±7,45 m"), "7.5");
    assert.equal(normCell({ norm: "date" }, "05/03/2026"), "2026-03-05");
  });
});

describe("Date & timezone safety (TZ=America/Manaus)", () => {
  test("toISODate preserves YYYY and YYYY-MM without UTC-4 date shift", () => {
    assert.equal(toISODate("2026"), "2026");
    assert.equal(toISODate("2026-03"), "2026-03");
    assert.equal(toISODate("2026/3"), "2026-03");
    assert.equal(toISODate("2026.12"), "2026-12");
    assert.equal(toISODate("2026-01"), "2026-01");
  });

  test("toISODate parses DD/MM/YYYY, MM/DD/YYYY disambiguation, YYYY-MM-DD, and Excel serials", () => {
    assert.equal(toISODate("05/03/2026"), "2026-03-05");
    assert.equal(toISODate("5/3/26"), "2026-03-05");
    assert.equal(toISODate("15-08-99"), "1999-08-15");
    assert.equal(toISODate("03/25/2026"), "2026-03-25"); // second part > 12 -> mm/dd
    assert.equal(toISODate("2026-03-01"), "2026-03-01");
    assert.equal(toISODate("2026/3/5"), "2026-03-05");
    assert.equal(toISODate("2026-03-01T23:30:00Z"), "2026-03-01");
    assert.equal(toISODate("46082"), "2026-03-01"); // Excel serial
    assert.equal(toISODate("Mar 1, 2026"), "2026-03-01");
  });

  test("toISODate handles blanks and preserves unrecognized strings", () => {
    assert.equal(toISODate(""), "");
    assert.equal(toISODate("NA"), "");
    assert.equal(toISODate("-"), "");
    assert.equal(toISODate("estação chuvosa"), "estação chuvosa");
  });

  test("hojeLocal uses local calendar date (avoids UTC next-day rollover after 20:00 Manaus)", () => {
    const live = hojeLocal();
    assert.match(live, /^\d{4}-\d{2}-\d{2}$/);
    const now = new Date();
    const expectedLive = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    assert.equal(live, expectedLive);

    // 2026-03-15T01:30:00Z is 2026-03-14 21:30:00 in America/Manaus (UTC-4)
    const utcInstant = Date.UTC(2026, 2, 15, 1, 30, 0);
    const RealDate = globalThis.Date;
    class FixedDate extends RealDate {
      constructor(...args) {
        super(...(args.length ? args : [utcInstant]));
      }
      static now() { return utcInstant; }
    }
    globalThis.Date = FixedDate;
    try {
      const mocked = new Date();
      const expectedMock = `${mocked.getFullYear()}-${String(mocked.getMonth() + 1).padStart(2, "0")}-${String(mocked.getDate()).padStart(2, "0")}`;
      assert.equal(hojeLocal(), expectedMock);
      if (mocked.getTimezoneOffset() === 240) {
        assert.equal(hojeLocal(), "2026-03-14");
        assert.notEqual(hojeLocal(), mocked.toISOString().slice(0, 10));
      }
    } finally {
      globalThis.Date = RealDate;
    }
  });
});

describe("Domain & export helpers", () => {
  test("nextCollCode handles empty list, letter suffixes (TAJ102A/B -> TAJ103), padding, and mixed prefixes", () => {
    assert.equal(nextCollCode([]), "TAJ001");
    assert.equal(nextCollCode([{ code: "TAJ102A" }, { code: "TAJ102B" }]), "TAJ103");
    assert.equal(nextCollCode([{ code: "TAJ009" }]), "TAJ010");
    assert.equal(nextCollCode([{ code: "TAJ099" }]), "TAJ100");
    // Dominant prefix TAJ is not hijacked by a stray higher JPMA number
    assert.equal(
      nextCollCode([{ code: "TAJ010" }, { code: "TAJ011" }, { code: "JPMA999" }]),
      "TAJ012",
    );
    // Equal frequency tie-breaker favors TAJ
    assert.equal(
      nextCollCode([{ code: "JPMA050" }, { code: "TAJ012" }]),
      "TAJ013",
    );
    // Non-TAJ dominant prefix works cleanly
    assert.equal(
      nextCollCode([{ code: "JPMA 44" }, { code: "JPMA 45" }, { code: "TAJ001" }]),
      "JPMA 46",
    );
    // Unparseable codes yield empty string
    assert.equal(nextCollCode([{ code: "SEM-NUMERO" }]), "");
  });

  test("validarBackup accepts valid payloads and rejects malformed inputs", () => {
    const fullValid = { _deleted: { old1: 1700000000000 } };
    LISTS.forEach(k => { fullValid[k] = []; });
    fullValid.collections.push({ id: "c1", code: "TAJ001" });
    assert.doesNotThrow(() => validarBackup(fullValid));
    assert.doesNotThrow(() => validarBackup({ activities: [], manuscripts: [] }));

    for (const bad of [
      null,
      undefined,
      "json",
      123,
      [],
      {},
      { activities: [] }, // missing manuscripts
      { manuscripts: [] }, // missing activities
      { activities: "bad", manuscripts: [] },
      { activities: [], manuscripts: [], collections: {} },
      { activities: [], manuscripts: [], permits: "not-array" },
      { activities: [], manuscripts: [], collections: [null] },
      { activities: [], manuscripts: [], collections: [42] },
      { activities: [], manuscripts: [], collections: [[]] },
      { activities: [], manuscripts: [], _deleted: [] },
      { activities: [], manuscripts: [], _deleted: null },
      { activities: [], manuscripts: [], _deleted: "bad" },
    ]) {
      assert.throws(() => validarBackup(bad), Error);
    }
  });

  test("photoUrl allows https/http links and blocks javascript:/data: URIs", () => {
    assert.equal(
      photoUrl({ code: "TAJ001", photos: "https://drive.google.com/drive/folders/abc123" }),
      "https://drive.google.com/drive/folders/abc123",
    );
    assert.equal(
      photoUrl({ code: "TAJ001", photos: "http://example.org/img.jpg · https://other.org/2.jpg" }),
      "http://example.org/img.jpg",
    );

    const expectedFallback = DRIVE_SEARCH + encodeURIComponent("TAJ001");
    assert.equal(photoUrl({ code: "TAJ001", photos: "javascript:alert(1)" }), expectedFallback);
    assert.equal(photoUrl({ code: "TAJ001", photos: "JAVASCRIPT:alert(document.cookie)" }), expectedFallback);
    assert.equal(photoUrl({ code: "TAJ001", photos: "data:text/html,<script>alert(1)</script>" }), expectedFallback);
    assert.equal(photoUrl({ code: "TAJ001", photos: "vbscript:msgbox(1)" }), expectedFallback);
    assert.equal(photoUrl({ code: "TAJ001", photos: "" }), expectedFallback);

    assert.equal(photoUrl({ code: "", photos: "javascript:alert(1)" }), "");
    assert.equal(photoUrl({ code: "", photos: "data:image/png;base64,AAAA" }), "");
  });

  test("parseCSV & detectDelim handle semicolon, comma, quoted fields, escaped quotes, and DMS quotes", () => {
    assert.equal(detectDelim("code;lat;lon;notes"), ";");
    assert.equal(detectDelim("code,lat,lon,notes"), ",");
    assert.equal(detectDelim("singlecol"), ",");

    const semi = [
      `code;species;notes`,
      `TAJ001;Ophiocordyceps sp.;"Folha; ""úmida""\nno baixio"`,
      `TAJ002;Ophiocordyceps sobolifera;2°55'47.2" S`,
      ``,
    ].join("\r\n");
    const rowsSemi = parseCSV(semi, ";");
    assert.equal(rowsSemi.length, 3);
    assert.deepEqual(rowsSemi[0], ["code", "species", "notes"]);
    assert.deepEqual(rowsSemi[1], ["TAJ001", "Ophiocordyceps sp.", `Folha; "úmida"\nno baixio`]);
    assert.deepEqual(rowsSemi[2], ["TAJ002", "Ophiocordyceps sobolifera", `2°55'47.2" S`]);

    const comma = `code,site,notes\nTAJ010,"Reserva Ducke, Manaus","com ""aspas"", ok"\n`;
    const rowsComma = parseCSV(comma, ",");
    assert.deepEqual(rowsComma, [
      ["code", "site", "notes"],
      ["TAJ010", "Reserva Ducke, Manaus", `com "aspas", ok`],
    ]);
  });

  test("segItalico & italico italicize genus/epithet while keeping qualifiers, higher taxa, and prose roman", () => {
    assert.deepEqual(segItalico("Ophiocordyceps sobolifera"), [
      { ital: true, txt: "Ophiocordyceps sobolifera" },
    ]);
    assert.deepEqual(segItalico("Ophiocordyceps sp. nov."), [
      { ital: true, txt: "Ophiocordyceps" },
      { ital: false, txt: "sp. nov." },
    ]);
    assert.deepEqual(segItalico("Ophiocordyceps cf. araracuarensis"), [
      { ital: true, txt: "Ophiocordyceps" },
      { ital: false, txt: "cf." },
      { ital: true, txt: "araracuarensis" },
    ]);
    assert.deepEqual(segItalico("Ophiocordyceps kniphofioides s.l. sp. nov."), [
      { ital: true, txt: "Ophiocordyceps kniphofioides" },
      { ital: false, txt: "s.l. sp. nov." },
    ]);
    assert.deepEqual(segItalico("Ophiocordycipitaceae"), [
      { ital: false, txt: "Ophiocordycipitaceae" },
    ]);
    assert.deepEqual(segItalico("Hypocreales"), [
      { ital: false, txt: "Hypocreales" },
    ]);
    assert.deepEqual(segItalico("Heteroptera Cicadidae"), [
      { ital: false, txt: "Heteroptera Cicadidae" },
    ]);
    assert.deepEqual(segItalico("Fulgoromorpha"), [
      { ital: false, txt: "Fulgoromorpha" },
    ]);
    assert.deepEqual(segItalico("Ophiocordyceps sobre folha"), [
      { ital: true, txt: "Ophiocordyceps" },
      { ital: false, txt: "sobre folha" },
    ]);
    assert.equal(
      italico("Ophiocordyceps cf. <script>"),
      "<i>Ophiocordyceps</i> cf. &lt;script&gt;",
    );
  });

  test("utf8Bytes accurately measures multibyte pt-BR accents and emoji (> UTF-16 .length)", () => {
    assert.equal(utf8Bytes(""), 0);
    assert.equal(utf8Bytes(null), 0);
    assert.equal(utf8Bytes("TAJ001-Ducke"), 12);

    const ptbr = "Amazônia — estação chuvosa, licenças, área (ção, úmido, não)";
    assert.ok(utf8Bytes(ptbr) > ptbr.length, "pt-BR UTF-8 byte length must exceed UTF-16 .length");
    assert.equal(utf8Bytes(ptbr), Buffer.byteLength(ptbr, "utf8"));

    const emoji = "🌿";
    assert.equal(emoji.length, 2);
    assert.equal(utf8Bytes(emoji), 4);
  });
});
