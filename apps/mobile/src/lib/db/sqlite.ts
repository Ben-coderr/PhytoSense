import * as SQLite from 'expo-sqlite';
import plantsSeed from './plants_seed.json';

/**
 * Raise this whenever the catalogue schema or the seeding changes, so an
 * upgrading device rebuilds its copy instead of keeping the old one.
 *
 * 2: the seeder was reading field names the exporter does not write
 *    (scientific_name, composition, biological_activity, composition_tags),
 *    so every row was stored with an empty name and no compounds. Adds
 *    plant_activity, synonyms, and the catalogue's real safety flags.
 */
const CATALOGUE_SCHEMA_VERSION = 2;

let dbInstance: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (dbInstance) return dbInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = await SQLite.openDatabaseAsync('plants.db');
    await initSchemaAndSeed(db);
    dbInstance = db;
    return db;
  })();

  return initPromise;
}

async function initSchemaAndSeed(db: SQLite.SQLiteDatabase): Promise<void> {
  // 1. Create Core Tables
  await db.execAsync(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS plant (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      accepted_name TEXT NOT NULL,
      family TEXT NOT NULL,
      region TEXT,
      part_used TEXT,
      composition_raw TEXT,
      activity_raw TEXT
    );

    CREATE TABLE IF NOT EXISTS plant_name (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_id INTEGER NOT NULL,
      lang TEXT NOT NULL,
      name TEXT NOT NULL,
      notes TEXT,
      kind TEXT DEFAULT 'vernacular',
      FOREIGN KEY(plant_id) REFERENCES plant(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS compound (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      chem_class TEXT
    );

    CREATE TABLE IF NOT EXISTS plant_compound (
      plant_id INTEGER NOT NULL,
      compound_id INTEGER NOT NULL,
      PRIMARY KEY (plant_id, compound_id),
      FOREIGN KEY(plant_id) REFERENCES plant(id) ON DELETE CASCADE,
      FOREIGN KEY(compound_id) REFERENCES compound(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS safety_flag (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_id INTEGER NOT NULL,
      flag TEXT NOT NULL,
      severity TEXT NOT NULL,
      note TEXT,
      route TEXT,
      basis TEXT,
      FOREIGN KEY(plant_id) REFERENCES plant(id) ON DELETE CASCADE
    );

    -- The therapeutic activities, with the provenance the catalogue records.
    -- Without this the device had no activity data at all.
    CREATE TABLE IF NOT EXISTS plant_activity (
      plant_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      label_fr TEXT,
      label_en TEXT,
      label_ar TEXT,
      basis TEXT,
      strength TEXT,
      excerpt TEXT,
      PRIMARY KEY (plant_id, code),
      FOREIGN KEY(plant_id) REFERENCES plant(id) ON DELETE CASCADE
    );

    -- Last-known weather per location, so the offline agronomy engine has
    -- real figures to compute from instead of inventing them.
    CREATE TABLE IF NOT EXISTS weather_cache (
      location_key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      cached_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS journal_entry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plant_id INTEGER,
      plant_name TEXT NOT NULL,
      notes TEXT,
      photo_uri TEXT,
      latitude REAL,
      longitude REAL,
      watering_interval_days INTEGER DEFAULT 3,
      last_watered TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // 2. Create FTS5 Virtual Table (with graceful fallback if engine lacks FTS5)
  try {
    await db.execAsync(`
      CREATE VIRTUAL TABLE IF NOT EXISTS plant_fts USING fts5(
        plant_id UNINDEXED,
        scientific_name,
        french_name,
        arabic_name,
        family,
        region
      );
    `);
  } catch (e) {
    console.warn('FTS5 virtual table init warning:', e);
  }

  // 3. Seed, or re-seed when the catalogue shape has moved on.
  //
  // "Seed only when the table is empty" is not enough on an upgrade: a device
  // carrying the previous build already holds a full table, so a fix to the
  // seeding would never reach it. Anyone upgrading from a build before this
  // has 155 rows with empty names, which no search can match.
  //
  // Bump CATALOGUE_SCHEMA_VERSION whenever the seeding or the schema changes.
  const versionRow = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = versionRow?.user_version ?? 0;

  if (current < CATALOGUE_SCHEMA_VERSION) {
    // Only the catalogue is rebuilt. journal_entry and weather_cache hold the
    // user's own data and are deliberately left alone.
    await db.execAsync(`
      DELETE FROM plant_compound;
      DELETE FROM compound;
      DELETE FROM safety_flag;
      DELETE FROM plant_name;
      DELETE FROM plant;
    `);
    try {
      await db.execAsync('DELETE FROM plant_activity; DELETE FROM plant_fts;');
    } catch {
      /* table may not exist on a very old install */
    }
    await seedPlantsData(db);
    await db.execAsync(`PRAGMA user_version = ${CATALOGUE_SCHEMA_VERSION}`);
  } else {
    const countRow = await db.getFirstAsync<{ count: number }>(
      'SELECT count(*) as count FROM plant'
    );
    if (!countRow || countRow.count === 0) {
      await seedPlantsData(db);
      await db.execAsync(`PRAGMA user_version = ${CATALOGUE_SCHEMA_VERSION}`);
    }
  }
}

async function seedPlantsData(db: SQLite.SQLiteDatabase): Promise<void> {
  try {
    await db.withTransactionAsync(async () => {
      let plantId = 1;
      for (const p of plantsSeed as any[]) {
        // These names must match data/pipelines/08_export_mobile_seed.py.
        // They did not: the seeder read p.scientific_name, p.composition,
        // p.biological_activity and p.composition_tags, none of which the
        // exporter writes. Every plant was therefore stored with an empty
        // name and no compounds, which is why searching the bundled
        // catalogue for a species it contains returned nothing.
        const acceptedName = (p.accepted_name || '').replace(/^"|"$/g, '').trim();
        if (!acceptedName) continue;
        const family = p.family || 'Unknown';
        const region = p.region || null;
        const partUsed = p.part_used || null;
        const compRaw = p.composition_raw || null;
        const actRaw = p.activity_raw || null;

        await db.runAsync(
          `INSERT INTO plant (id, accepted_name, family, region, part_used, composition_raw, activity_raw)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [plantId, acceptedName, family, region, partUsed, compRaw, actRaw]
        );

        if (p.french_name) {
          await db.runAsync(
            `INSERT INTO plant_name (plant_id, lang, name, kind) VALUES (?, 'fr', ?, 'vernacular')`,
            [plantId, String(p.french_name).trim()]
          );
        }

        if (p.arabic_name) {
          const arName = String(p.arabic_name).replace(/^"|"$/g, '').trim();
          if (arName) {
            await db.runAsync(
              `INSERT INTO plant_name (plant_id, lang, name, kind) VALUES (?, 'ar', ?, 'vernacular')`,
              [plantId, arName]
            );
          }
        }

        // Synonyms are how a reader who knows an older binomial finds the
        // plant at all, so they are indexed rather than dropped.
        if (Array.isArray(p.alt_names)) {
          for (const alt of p.alt_names) {
            const name = String(alt || '').trim();
            if (name) {
              await db.runAsync(
                `INSERT INTO plant_name (plant_id, lang, name, kind) VALUES (?, 'la', ?, 'synonym')`,
                [plantId, name]
              );
            }
          }
        }

        if (Array.isArray(p.compounds)) {
          for (const cTag of p.compounds) {
            if (!cTag) continue;
            await db.runAsync(
              `INSERT OR IGNORE INTO compound (name, chem_class) VALUES (?, 'secondary_metabolite')`,
              [cTag]
            );
            const compRow = await db.getFirstAsync<{ id: number }>(
              'SELECT id FROM compound WHERE name = ?',
              [cTag]
            );
            if (compRow) {
              await db.runAsync(
                `INSERT OR IGNORE INTO plant_compound (plant_id, compound_id) VALUES (?, ?)`,
                [plantId, compRow.id]
              );
            }
          }
        }

        if (Array.isArray(p.activities)) {
          for (const a of p.activities) {
            if (!a?.code) continue;
            await db.runAsync(
              `INSERT OR IGNORE INTO plant_activity
                 (plant_id, code, label_fr, label_en, label_ar, basis, strength, excerpt)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [plantId, a.code, a.label_fr || null, a.label_en || null,
               a.label_ar || null, a.basis || null, a.strength || null, a.excerpt || null]
            );
          }
        }

        // The real, sourced contraindications. This used to invent one
        // instead: every Asteraceae was given an allergy warning the data
        // never recorded, while the 52 flags the catalogue does hold -- each
        // with a route and a stated basis -- were ignored entirely.
        if (Array.isArray(p.safety_flags)) {
          for (const f of p.safety_flags) {
            if (!f?.flag) continue;
            await db.runAsync(
              `INSERT INTO safety_flag (plant_id, flag, severity, note, route, basis)
               VALUES (?, ?, ?, ?, ?, ?)`,
              [plantId, f.flag, f.severity || 'info', f.note || null,
               f.route || null, f.basis || null]
            );
          }
        }

        try {
          await db.runAsync(
            `INSERT INTO plant_fts (plant_id, scientific_name, french_name, arabic_name, family, region)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              plantId,
              [acceptedName, ...(Array.isArray(p.alt_names) ? p.alt_names : [])].join(' '),
              p.french_name || '',
              String(p.arabic_name || '').replace(/^"|"$/g, ''),
              family,
              region || '',
            ]
          );
        } catch {
          // FTS5 unavailable; the LIKE fallback in searchPlantsOffline covers it.
        }

        plantId++;
      }
    });
  } catch (err) {
    console.warn('Seeding plants database warning:', err);
  }
}

export interface PlantSearchResult {
  id: number;
  scientific_name: string;
  french_name: string;
  arabic_name: string;
  family: string;
}

export interface JournalEntry {
  id: number;
  plant_id?: number | null;
  plant_name: string;
  notes?: string;
  photo_uri?: string;
  latitude?: number | null;
  longitude?: number | null;
  watering_interval_days: number;
  last_watered?: string;
  created_at: string;
}

export async function searchPlantsOffline(query: string): Promise<PlantSearchResult[]> {
  const db = await getDatabase();
  const trimmed = (query || '').trim();

  // If query is blank, return sample list of diverse taxa
  if (trimmed.length < 2) {
    try {
      const rows = await db.getAllAsync<any>(
        `SELECT p.id, p.accepted_name as scientific_name, p.family,
                (SELECT name FROM plant_name WHERE plant_id = p.id AND lang = 'fr' LIMIT 1) as french_name,
                (SELECT name FROM plant_name WHERE plant_id = p.id AND lang = 'ar' LIMIT 1) as arabic_name
         FROM plant p
         ORDER BY p.id ASC
         LIMIT 20`
      );
      return rows.map((r: any) => ({
        id: r.id,
        scientific_name: r.scientific_name,
        french_name: r.french_name || '',
        arabic_name: r.arabic_name || '',
        family: r.family || '',
      }));
    } catch {
      return [];
    }
  }

  // 1. Attempt FTS5 Search
  try {
    const cleaned = trimmed.replace(/['"*]/g, '');
    const ftsQuery = `"${cleaned}"*`;
    const ftsRows = await db.getAllAsync<any>(
      // Rank by relevance, not rowid. Without an ORDER BY, FTS5 returns
       // rows in storage order, so searching "Thymus" put Thymelaeaceae
       // plants above the two actual Thymus species. The weights put the
       // scientific name first and the family last: a plant whose name
       // matches is a better answer than one that merely shares a family.
       `SELECT p.id, p.accepted_name as scientific_name, p.family,
              fts.french_name, fts.arabic_name
       FROM plant_fts fts
       JOIN plant p ON p.id = fts.plant_id
       WHERE plant_fts MATCH ?
       ORDER BY bm25(plant_fts, 0.0, 10.0, 6.0, 6.0, 1.0, 0.5)
       LIMIT 25`,
      [ftsQuery]
    );

    if (ftsRows && ftsRows.length > 0) {
      return ftsRows.map((r: any) => ({
        id: r.id,
        scientific_name: r.scientific_name,
        french_name: r.french_name || '',
        arabic_name: r.arabic_name || '',
        family: r.family || '',
      }));
    }
  } catch (ftsErr) {
    // FTS5 unavailable or match syntax error - gracefully continue to SQL LIKE fallback
  }

  // 2. Robust SQL LIKE Fallback (guaranteed to work in all SQLite environments)
  try {
    const pattern = `%${trimmed}%`;
    const likeRows = await db.getAllAsync<any>(
      `SELECT DISTINCT p.id, p.accepted_name as scientific_name, p.family,
              (SELECT name FROM plant_name WHERE plant_id = p.id AND lang = 'fr' LIMIT 1) as french_name,
              (SELECT name FROM plant_name WHERE plant_id = p.id AND lang = 'ar' LIMIT 1) as arabic_name
       FROM plant p
       LEFT JOIN plant_name pn ON pn.plant_id = p.id
       WHERE p.accepted_name LIKE ?
          OR p.family LIKE ?
          OR pn.name LIKE ?
       -- Same ordering intent as the FTS branch: a name that starts with the
       -- query, then a name that contains it, then a vernacular, and only
       -- then a family match. Alphabetical order ignored relevance entirely.
       ORDER BY
         CASE
           WHEN p.accepted_name LIKE ? THEN 0
           WHEN p.accepted_name LIKE ? THEN 1
           WHEN pn.name LIKE ? THEN 2
           ELSE 3
         END,
         length(p.accepted_name),
         p.accepted_name ASC
       LIMIT 25`,
      [pattern, pattern, pattern, `${trimmed}%`, pattern, pattern]
    );

    return likeRows.map((r: any) => ({
      id: r.id,
      scientific_name: r.scientific_name,
      french_name: r.french_name || '',
      arabic_name: r.arabic_name || '',
      family: r.family || '',
    }));
  } catch (likeErr) {
    console.warn('Fallback LIKE search error:', likeErr);
    return [];
  }
}

export async function getJournalEntries(): Promise<JournalEntry[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<any>(
    'SELECT * FROM journal_entry ORDER BY id DESC'
  );
  return rows.map((r: any) => ({
    id: r.id,
    plant_id: r.plant_id,
    plant_name: r.plant_name,
    notes: r.notes || '',
    photo_uri: r.photo_uri || '',
    latitude: r.latitude,
    longitude: r.longitude,
    watering_interval_days: r.watering_interval_days || 3,
    last_watered: r.last_watered,
    created_at: r.created_at,
  }));
}

export async function addJournalEntry(entry: {
  plant_id?: number | null;
  plant_name: string;
  notes?: string;
  photo_uri?: string;
  latitude?: number | null;
  longitude?: number | null;
  watering_interval_days?: number;
}): Promise<number> {
  const db = await getDatabase();
  const today = new Date().toISOString().split('T')[0];
  const res = await db.runAsync(
    `INSERT INTO journal_entry (plant_id, plant_name, notes, photo_uri, latitude, longitude, watering_interval_days, last_watered)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.plant_id ?? null,
      entry.plant_name,
      entry.notes ?? '',
      entry.photo_uri ?? '',
      entry.latitude ?? null,
      entry.longitude ?? null,
      entry.watering_interval_days ?? 3,
      today,
    ]
  );
  return res.lastInsertRowId;
}

export async function deleteJournalEntry(id: number): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM journal_entry WHERE id = ?', [id]);
}

export async function markPlantWatered(id: number): Promise<void> {
  const db = await getDatabase();
  const today = new Date().toISOString().split('T')[0];
  await db.runAsync('UPDATE journal_entry SET last_watered = ? WHERE id = ?', [today, id]);
}
