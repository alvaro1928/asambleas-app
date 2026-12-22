#!/usr/bin/env node
/**
 * Ensambla supabase/schema/restore/public-schema.sql desde snapshot/plain/*.sql
 * y genera MANIFEST.json con conteos verificables.
 */
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fixDoubleSemicolons, fixIndexSemicolons, normalizeSql } from './lib/mcp-parse.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.join(__dirname, '..')
const PLAIN = path.join(ROOT, 'supabase', 'schema', '.export-chunks', 'snapshot', 'plain')
const OUT_FILE = path.join(ROOT, 'supabase', 'schema', 'restore', 'public-schema.sql')
const MANIFEST_FILE = path.join(ROOT, 'supabase', 'schema', 'MANIFEST.json')
const PROJECT_REF = 'zbfwuabsgnrpizckeump'

const ENUMS_SQL = `DO $$ BEGIN CREATE TYPE public.quorum_event_type AS ENUM ('joined', 'heartbeat', 'activity', 'vote_cast', 'stale', 'offline', 'reconnected', 'quorum_recalculated', 'quorum_lost', 'quorum_recovered', 'admin_override', 'snapshot_created'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.quorum_presence_status AS ENUM ('online', 'idle', 'stale', 'offline'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE public.quorum_snapshot_type AS ENUM ('assembly_opening', 'voting_opening', 'voting_closing', 'quorum_change', 'assembly_closing', 'manual_check'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;`

const header = () => `-- =============================================================================
-- BACKUP DE ESQUEMA (solo estructura, sin datos)
-- Proyecto: asambleas-saas (${PROJECT_REF})
-- Schema: public
-- Generado: ${new Date().toISOString()}
--
-- Restaurar: ver supabase/schema/README.md
-- NO ejecutar scripts sueltos en supabase/*.sql — usar solo este archivo.
-- =============================================================================

SET client_min_messages TO warning;

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
`

/**
 * Índices UNIQUE que no provienen de un constraint. La captura antigua perdió la palabra
 * UNIQUE (escribía literalmente "CREATE \\1INDEX"), así que se restituye por nombre.
 */
const UNIQUE_INDEXES = ['idx_verif_registro_quorum_pregunta', 'poderes_activo_o_pendiente_otorgante_email']

function repairIndexes(sql) {
  return sql
    .replace(/CREATE \\1INDEX/g, 'CREATE INDEX')
    .split('\n')
    .map((line) =>
      UNIQUE_INDEXES.some((n) => line.startsWith(`CREATE INDEX IF NOT EXISTS ${n} `))
        ? line.replace('CREATE INDEX', 'CREATE UNIQUE INDEX')
        : line
    )
    .join('\n')
}

/** pg_attrdef guarda las columnas generadas como DEFAULT; una expresión con columnas debe ir como GENERATED. */
function repairGeneratedColumns(sql) {
  return sql.replace(
    /(total_represented_coefficient numeric\(12,6\)) DEFAULT (\(coeficiente_propio \+ coeficiente_delegado\))/,
    '$1 GENERATED ALWAYS AS $2 STORED'
  )
}

/** Las FK exigen que ya exista la PK/UNIQUE de la tabla referenciada: van siempre al final. */
function foreignKeysLast(sql) {
  const statements = sql
    .split(/;\s*\n/)
    .map((s) => s.trim().replace(/;$/, ''))
    .filter(Boolean)
  const isFk = (s) => /ADD CONSTRAINT[\s\S]*FOREIGN KEY/.test(s)
  return [...statements.filter((s) => !isFk(s)), ...statements.filter(isFk)].map((s) => `${s};`).join('\n')
}

async function readPlain(name, fix) {
  let sql = normalizeSql(await readFile(path.join(PLAIN, name), 'utf8'))
  if (fix === 'indexes') sql = repairIndexes(fixIndexSemicolons(sql))
  if (fix === 'tables') sql = repairGeneratedColumns(sql)
  if (fix === 'constraints') sql = foreignKeysLast(sql)
  if (fix === 'views') sql = fixDoubleSemicolons(sql)
  return sql.trim()
}

function countMatches(sql, pattern) {
  return (sql.match(pattern) ?? []).length
}

async function main() {
  const functionsA = await readPlain('functions_a.sql')
  const functionsB = await readPlain('functions_b.sql')
  const functions = `${functionsA}\n\n${functionsB}`

  const sections = [
    ['-- Custom ENUM types', ENUMS_SQL],
    ['-- Tables (structure only)', await readPlain('tables.sql', 'tables')],
    ['-- Primary keys, foreign keys, uniques, checks', await readPlain('constraints.sql', 'constraints')],
    ['-- Indexes', await readPlain('indexes.sql', 'indexes')],
    ['-- Functions', functions],
    ['-- Triggers', await readPlain('triggers.sql')],
    ['-- Views', await readPlain('views.sql', 'views')],
    ['-- Row Level Security (enable)', await readPlain('rls_enable.sql')],
    ['-- RLS policies', await readPlain('policies.sql')],
    ['-- Table comments', await readPlain('comments.sql')],
  ]

  const parts = [header()]
  const manifest = {
    project_ref: PROJECT_REF,
    generated_at: new Date().toISOString(),
    schema: 'public',
    source: 'supabase/schema/.export-chunks/snapshot/plain',
    counts: {},
    sections: {},
  }

  for (const [title, sql] of sections) {
    parts.push(`${title}\n\n${sql}`)
    manifest.sections[title.replace(/^--\s*/, '')] = {
      chars: sql.length,
      lines: sql.split('\n').length,
    }
  }

  const full = `${parts.join('\n\n')}\n`
  await mkdir(path.dirname(OUT_FILE), { recursive: true })
  await writeFile(OUT_FILE, full, 'utf8')

  const tablesSql = sections[1][1]
  manifest.counts = {
    tables: countMatches(tablesSql, /CREATE TABLE IF NOT EXISTS public\./g),
    functions: countMatches(functions, /CREATE OR REPLACE FUNCTION public\./g),
    triggers: countMatches(sections[5][1], /CREATE TRIGGER /g),
    views: countMatches(sections[6][1], /CREATE OR REPLACE VIEW public\./g),
    rls_tables: countMatches(sections[7][1], /ENABLE ROW LEVEL SECURITY/g),
    policies: countMatches(sections[8][1], /^CREATE POLICY /gm),
    comments: countMatches(sections[9][1], /^COMMENT ON TABLE /gm),
  }
  manifest.file = 'supabase/schema/restore/public-schema.sql'
  manifest.size_bytes = Buffer.byteLength(full, 'utf8')

  await writeFile(MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

  const plainFiles = (await readdir(PLAIN)).filter((f) => f.endsWith('.sql'))
  console.log(`Plain files: ${plainFiles.length}`)
  console.log(`Counts:`, manifest.counts)
  console.log(`Escrito: ${OUT_FILE} (${manifest.size_bytes} bytes)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
