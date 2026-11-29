// Восстанавливаемый каталог. Геометрия и подробные отчёты остаются в JSON.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const project = fileURLToPath(new URL('../../',import.meta.url));
const read = file => JSON.parse(fs.readFileSync(file,'utf8'));

export function openCatalog({file=path.join(project,'catalog-data/buildings.sqlite'),
  root=path.join(project,'imports')}={}) {
  if (file!==':memory:') fs.mkdirSync(path.dirname(file),{recursive:true});
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA busy_timeout=15000;
      CREATE TABLE IF NOT EXISTS buildings (
        id TEXT PRIMARY KEY, source_id TEXT NOT NULL UNIQUE, building_id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL, source_name TEXT, address TEXT, directory TEXT NOT NULL,
        floors INTEGER NOT NULL, targets INTEGER NOT NULL, available INTEGER NOT NULL,
        pairs INTEGER NOT NULL, connected INTEGER, imported_at TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS building_edits (
        id TEXT PRIMARY KEY, display_name TEXT, deleted INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE VIEW IF NOT EXISTS active_buildings AS
        SELECT b.id, COALESCE(e.display_name,b.name) AS name, b.address, b.floors,
          b.connected,b.pairs,b.directory,b.source_name
        FROM buildings b LEFT JOIN building_edits e ON b.id=e.id
        WHERE COALESCE(e.deleted,0)=0`);
    const insert = db.prepare('INSERT INTO buildings VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const duplicate = db.prepare('SELECT id FROM buildings WHERE source_id IN (?,?) OR building_id IN (?,?)');
    function add(id, directory, meta, plan, report, audit, imported) {
      const buildingId = String(meta.buildingId ?? plan.id ?? meta.sourceId);
      const source = String(meta.sourceId ?? buildingId);
      if (duplicate.get(source,buildingId,source,buildingId)) throw new Error('Этот план уже импортирован.');
      const total = report.catalog.length;
      insert.run(id,source,buildingId,meta.name,plan.name ?? null,plan.address ?? null,directory,
        report.floors.length,total,report.catalog.filter(r=>r.approach).length,total*(total-1)/2,
        audit ? audit.pairs-audit.failed : null,imported ? meta.importedAt ?? null : null);
    }
    function transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { fn(); db.exec('COMMIT'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    // Состояние 2 фиксируем до удаления файлов. После прерывания очистку завершит переиндексация.
    function finishPurge(id) {
      if (!/^floors-\d+$/.test(id)) return; // Встроенные планы входят в образ и могут иметь общий исходник.
      const directory = path.resolve(root,id);
      if (path.dirname(directory)!==path.resolve(root)) throw new Error('Некорректный путь здания.');
      fs.rmSync(directory,{recursive:true,force:true});
      db.prepare('DELETE FROM building_edits WHERE id=? AND deleted=2').run(id);
    }
    // Блокировка исключает гонку между переиндексацией и публикацией нового каталога файлов.
    transaction(()=>{
      db.exec('DELETE FROM buildings');
      const purged=new Set(db.prepare('SELECT id FROM building_edits WHERE deleted=2').all().map(row=>row.id));
      for (const id of purged) finishPurge(id);
      const bundled = path.join(project,'data/buildings');
      const auditFile = path.join(project,'build/route-audit.json');
      const audits = fs.existsSync(auditFile) ? read(auditFile) : [];
      for (const id of fs.readdirSync(bundled)) {
        if (purged.has(id)) continue;
        const directory = 'data/buildings/'+id;
        const meta = read(path.join(bundled,id,'building.json'));
        const plan = read(path.join(bundled,meta.source ?? id,'plan.json'));
        const report = read(path.join(project,'build',id+'.json'));
        add(id,directory,meta,plan,report,audits.find(a=>a.building===meta.name),false);
      }
      for (const entry of fs.existsSync(root) ? fs.readdirSync(root,{withFileTypes:true}) : []) {
        if (!entry.isDirectory() || !/^floors-\d+$/.test(entry.name)) continue;
        const dir = path.join(root,entry.name);
        add(entry.name,'imports/'+entry.name,...['building','plan','report','audit'].map(k=>read(path.join(dir,k+'.json'))),true);
      }
    });
    return {
      db,
      trash() {
        return db.prepare(`SELECT b.id,COALESCE(e.display_name,b.name) AS name,b.address
          FROM buildings b JOIN building_edits e ON e.id=b.id WHERE e.deleted=1 ORDER BY name`).all();
      },
      restore(id) {
        const result=db.prepare('UPDATE building_edits SET deleted=0 WHERE id=? AND deleted=1').run(id);
        if (!result.changes) throw new Error('Здания нет в корзине.');
      },
      purge(id) {
        transaction(()=>{
          const result=db.prepare('UPDATE building_edits SET deleted=2,display_name=NULL WHERE id=? AND deleted=1').run(id);
          if (!result.changes) throw new Error('Здания нет в корзине.');
          db.prepare('DELETE FROM buildings WHERE id=?').run(id);
        });
        transaction(()=>{
          if (db.prepare('SELECT id FROM building_edits WHERE id=? AND deleted=2').get(id)) finishPurge(id);
        });
      },
      edit(id,name) {
        transaction(()=>{
          if (!db.prepare('SELECT id FROM active_buildings WHERE id=?').get(id)) throw new Error('Здание не найдено.');
          if (name===null) {
            db.prepare('INSERT INTO building_edits(id,deleted) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET deleted=1').run(id);
          } else {
            if (typeof name!=='string' || !name.trim() || name.trim().length>160) throw new Error('Введите название от 1 до 160 символов.');
            db.prepare('INSERT INTO building_edits(id,display_name) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name').run(id,name.trim());
          }
        });
      },
      hasSource: id=>Boolean(duplicate.get(id,id,id,id)),
      publish(id,stage,destination,meta,plan,report,audit) {
        transaction(()=>{
          add(id,'imports/'+id,meta,plan,report,audit,true);
          fs.renameSync(stage,destination);
        });
      }
    };
  } catch(error) { db.close(); throw error; }
}
