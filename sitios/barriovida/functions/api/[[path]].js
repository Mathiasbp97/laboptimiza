import PROY from '../_datos/proyecto.js';   // configuración del proyecto: unidades iniciales, parámetros, unidades ocultas
const INICIALES = PROY.iniciales || [];
// ============================================================================
// KTA · API del panel del showroom · Cloudflare Pages Functions + D1 (binding: DB)
// Una base de datos por proyecto: cada desarrolladora ve solo lo suyo.
// v2 · Gestión comercial completa (reemplaza la planilla de la gerencia comercial):
//   precios por modalidad (preventa / durante obra / lista / contado), ventas con cliente,
//   asesor interno, intermediario externo, referidor y canal; planes de pago con cuotas,
//   cobranzas (pagos parciales), comisiones por rol, equipo comercial y parámetros.
//
// Público
//   GET  /api/public                   unidades (sin datos de clientes)
//   POST /api/evento                   {tipo:'vista'|'consulta', unidad, origen}
//   POST /api/consulta                 {nombre, telefono, email?, unidad?, intencion?, origen?}
//   GET  /api/inmobiliaria/:slug       {nombre, whatsapp}
// Acceso
//   GET  /api/estado · POST /api/setup · POST /api/login · POST /api/logout
// Admin (Bearer token)
//   GET  /api/admin/todo
//   POST /api/admin/importar           {unidades:[...], reemplazar?|actualizar?}
//   POST /api/admin/importar-excel     {unidades:[...], ventas:[...], vendedores:[...], reemplazarVentas?}
//   POST /api/admin/precios            {cambios:[{id, precio, precio_preventa?, precio_obra?, precio_contado?, usd_obra?}], detalle}
//   PUT  /api/admin/unidad/:id         {estado?, precio_lista?, precio_contado?, precio_obra?, precio_preventa?, mostrar_precio?, nota?}
//   POST /api/admin/venta              {unidad_id, estado, cliente, ..., cuotas:[...]}
//   PUT  /api/admin/venta/:id          {campos..., cuotas?:[...]}   (las cuotas cobradas se conservan)
//   POST /api/admin/venta/:id/anular   {motivo}
//   POST /api/admin/pago               {cuota_id, fecha, monto, medio?, comprobante?, notas?}
//   DELETE /api/admin/pago/:id
//   PUT  /api/admin/cuota/:id          {pagado, fecha_pago, monto_pagado}   (compatibilidad)
//   POST /api/admin/vendedor · PUT /api/admin/vendedor/:id
//   PUT  /api/admin/comision/:id       {estado?, pct?, monto?, fecha_pago?, notas?, beneficiario?}
//   POST /api/admin/venta/:id/comisiones   regenera las comisiones no pagadas con los parámetros vigentes
//   PUT  /api/admin/parametros         {clave: valor, ...}
//   PUT  /api/admin/consulta/:id · POST/PUT /api/admin/inmobiliaria · POST /api/admin/usuario · PUT /api/admin/password
// ============================================================================

const ESTADOS = ['libre', 'reservado', 'senado', 'vendido', 'bloqueado'];
const EST_CONSULTA = ['nueva', 'contactado', 'visita', 'reserva', 'cerrada', 'descartada'];
const TIPOS_VEND = ['asesor', 'gerente', 'intermediario', 'referidor', 'directorio'];
const SCHEMA = `CREATE TABLE IF NOT EXISTS unidades (id TEXT PRIMARY KEY, grupo TEXT, orden INTEGER, tip TEXT, m2 REAL, estado TEXT DEFAULT 'libre', precio_lista INTEGER, mostrar_precio INTEGER DEFAULT 1, updated_at TEXT);
CREATE TABLE IF NOT EXISTS ventas (id INTEGER PRIMARY KEY AUTOINCREMENT, unidad_id TEXT, estado TEXT, cliente TEXT, documento TEXT, telefono TEXT, email TEXT, fecha TEXT, precio_cerrado INTEGER, vendedor TEXT, notas TEXT, activo INTEGER DEFAULT 1, created_at TEXT, updated_at TEXT, creado_por TEXT);
CREATE INDEX IF NOT EXISTS ix_ventas_u ON ventas(unidad_id, activo);
CREATE TABLE IF NOT EXISTS cuotas (id INTEGER PRIMARY KEY AUTOINCREMENT, venta_id INTEGER, n INTEGER, concepto TEXT, fecha TEXT, monto INTEGER, pagado INTEGER DEFAULT 0, fecha_pago TEXT, monto_pagado INTEGER DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_cuotas_v ON cuotas(venta_id);
CREATE TABLE IF NOT EXISTS consultas (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, nombre TEXT, telefono TEXT, email TEXT, unidad TEXT, intencion TEXT, origen TEXT, estado TEXT DEFAULT 'nueva', notas TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS ix_consultas ON consultas(ts);
CREATE TABLE IF NOT EXISTS inmobiliarias (slug TEXT PRIMARY KEY, nombre TEXT, whatsapp TEXT, activo INTEGER DEFAULT 1, creado TEXT);
CREATE TABLE IF NOT EXISTS usuarios (email TEXT PRIMARY KEY, nombre TEXT, salt TEXT, hash TEXT, creado TEXT);
CREATE TABLE IF NOT EXISTS sesiones (token TEXT PRIMARY KEY, email TEXT, exp TEXT);
CREATE TABLE IF NOT EXISTS historial (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, email TEXT, accion TEXT, detalle TEXT);
CREATE TABLE IF NOT EXISTS eventos (id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, tipo TEXT, unidad TEXT, origen TEXT);
CREATE INDEX IF NOT EXISTS ix_eventos ON eventos(ts, unidad);
CREATE TABLE IF NOT EXISTS vendedores (id INTEGER PRIMARY KEY AUTOINCREMENT, nombre TEXT, tipo TEXT, empresa TEXT, telefono TEXT, email TEXT, pct REAL, activo INTEGER DEFAULT 1, creado TEXT);
CREATE TABLE IF NOT EXISTS comisiones (id INTEGER PRIMARY KEY AUTOINCREMENT, venta_id INTEGER, rol TEXT, beneficiario TEXT, pct REAL, base INTEGER, monto INTEGER, moneda TEXT, estado TEXT DEFAULT 'pendiente', fecha_pago TEXT, notas TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS ix_com_v ON comisiones(venta_id);
CREATE TABLE IF NOT EXISTS pagos (id INTEGER PRIMARY KEY AUTOINCREMENT, venta_id INTEGER, cuota_id INTEGER, fecha TEXT, monto INTEGER, moneda TEXT, medio TEXT, comprobante TEXT, notas TEXT, creado_por TEXT, created_at TEXT);
CREATE INDEX IF NOT EXISTS ix_pagos_v ON pagos(venta_id);
CREATE TABLE IF NOT EXISTS parametros (k TEXT PRIMARY KEY, v TEXT)`;
// Columnas nuevas sobre tablas existentes (bases creadas con la versión anterior)
const ALTERS = [
  'ALTER TABLE unidades ADD COLUMN precio_contado INTEGER', 'ALTER TABLE unidades ADD COLUMN precio_obra INTEGER',
  'ALTER TABLE unidades ADD COLUMN precio_preventa INTEGER', 'ALTER TABLE unidades ADD COLUMN usd_obra REAL',
  "ALTER TABLE ventas ADD COLUMN moneda TEXT DEFAULT 'PYG'", 'ALTER TABLE ventas ADD COLUMN modalidad TEXT', 'ALTER TABLE ventas ADD COLUMN monto_reserva INTEGER',
  'ALTER TABLE ventas ADD COLUMN moneda_reserva TEXT', 'ALTER TABLE ventas ADD COLUMN fecha_contrato TEXT', 'ALTER TABLE ventas ADD COLUMN asesor TEXT',
  'ALTER TABLE ventas ADD COLUMN intermediario TEXT', 'ALTER TABLE ventas ADD COLUMN referidor TEXT', 'ALTER TABLE ventas ADD COLUMN canal TEXT',
  'ALTER TABLE ventas ADD COLUMN forma_pago TEXT', 'ALTER TABLE ventas ADD COLUMN tipo_inversion TEXT', 'ALTER TABLE ventas ADD COLUMN ciudad TEXT', 'ALTER TABLE ventas ADD COLUMN profesion TEXT', 'ALTER TABLE ventas ADD COLUMN grupo TEXT', 'ALTER TABLE ventas ADD COLUMN revisar TEXT',
  'ALTER TABLE ventas ADD COLUMN tc INTEGER', 'ALTER TABLE ventas ADD COLUMN precio_lista_al_cierre INTEGER',
  'ALTER TABLE cuotas ADD COLUMN notas TEXT',
  // bases de la versión «piso/pos» (Vidalta): columnas que la versión actual necesita
  'ALTER TABLE unidades ADD COLUMN grupo TEXT', 'ALTER TABLE unidades ADD COLUMN orden INTEGER', 'ALTER TABLE unidades ADD COLUMN mostrar_precio INTEGER DEFAULT 1',
  'ALTER TABLE ventas ADD COLUMN vendedor TEXT', 'ALTER TABLE ventas ADD COLUMN activo INTEGER DEFAULT 1', 'ALTER TABLE ventas ADD COLUMN creado_por TEXT',
  'ALTER TABLE ventas ADD COLUMN created_at TEXT', 'ALTER TABLE ventas ADD COLUMN updated_at TEXT', 'ALTER TABLE eventos ADD COLUMN origen TEXT',
  'ALTER TABLE cuotas ADD COLUMN monto_pagado INTEGER DEFAULT 0',
  "UPDATE unidades SET grupo = 'Piso ' || piso, orden = pos WHERE grupo IS NULL AND piso IS NOT NULL"];
// Parámetros por defecto: los de la planilla «PARÁMETROS DE PREVENTA» (se editan desde el panel)
const PARAM_BASE = {
  tc: '6000', desc_preventa: '10', recargo_lista: '5', desc_contado: '10', redondeo_usd: '100',
  entrega_min: '20', contra_entrega: '10', cuotas_preventa: '36', cuotas_obra: '24', cuotas_propia: '12',
  com_total: '5.5', com_gerente: '0.5', com_asesor: '', com_intermediario: '', com_referidor: '',
  nombre_gerente: 'Gerencia comercial', nombre_empresa: 'GAO', torre_en_venta: 'T1', mes_lista: '',
  dias_reserva_alerta: '15', fecha_entrega_obra: ''};
const PARAM_DEF = Object.assign({}, PARAM_BASE, PROY.params || {});
let LISTO = false;   // el esquema se crea solo la primera vez (no hace falta consola)

const json = (d, s = 200, extra = {}) => new Response(JSON.stringify(d), { status: s, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, extra) });
const err = (m, s = 400) => json({ error: m }, s);
const ahora = () => new Date().toISOString();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const rnd = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const txt = (v, n) => String(v ?? '').trim().slice(0, n);
const ID = /^[\w.-]{1,16}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fec = v => { const s = txt(v, 10); return FECHA.test(s) ? s : null; };
const ent = v => (v === null || v === undefined || v === '' || isNaN(Number(v))) ? null : Math.round(Number(v));
const num = v => (v === null || v === undefined || v === '' || isNaN(Number(v))) ? null : Number(v);
const mon = v => (v === 'USD' ? 'USD' : 'PYG');
const slugify = s => txt(s, 40).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function pbkdf2(password, saltHex) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}
function igual(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
async function usuarioDe(req, db) {
  const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!t) return null;
  return await db.prepare('SELECT s.email, u.nombre FROM sesiones s JOIN usuarios u ON u.email=s.email WHERE s.token=? AND s.exp>?').bind(t, ahora()).first() || null;
}
const log = (db, email, accion, detalle) => db.prepare('INSERT INTO historial (ts,email,accion,detalle) VALUES (?,?,?,?)').bind(ahora(), email, accion, typeof detalle === 'string' ? detalle : JSON.stringify(detalle)).run();
// Torres que todavía no muestran precios ni disponibilidad en el sitio (el panel las maneja igual). Para habilitarlas, sacarlas de acá.
const PROXIMAS = PROY.proximas || null;
const publico = e => (e === 'senado' ? 'reservado' : e === 'bloqueado' ? 'vendido' : e);

async function parametros(db) {
  const { results } = await db.prepare('SELECT k, v FROM parametros').all();
  const P = Object.assign({}, PARAM_DEF); results.forEach(r => { P[r.k] = r.v; }); return P;
}
// Campos de una venta (alta y edición)
// perfil del comprador (base de datos para ofrecer nuevos proyectos)
const perfil = (db, id, c) => db.prepare('UPDATE ventas SET tipo_inversion=?, ciudad=?, profesion=? WHERE id=?').bind(c.tipo_inversion, c.ciudad, c.profesion, id).run();
function camposVenta(b, prev = {}) {
  const v = k => (b[k] !== undefined ? b[k] : prev[k]);
  return {
    estado: String(v('estado') || ''), cliente: txt(v('cliente'), 120), documento: txt(v('documento'), 30), telefono: txt(v('telefono'), 30), email: txt(v('email'), 80),
    fecha: fec(v('fecha')), precio_cerrado: ent(v('precio_cerrado')), moneda: mon(v('moneda')), modalidad: txt(v('modalidad'), 30),
    monto_reserva: ent(v('monto_reserva')), moneda_reserva: mon(v('moneda_reserva') || v('moneda')), fecha_contrato: fec(v('fecha_contrato')),
    asesor: txt(v('asesor') ?? v('vendedor'), 80), intermediario: txt(v('intermediario'), 80), referidor: txt(v('referidor'), 80), canal: txt(v('canal'), 40),
    forma_pago: txt(v('forma_pago'), 1500), grupo: txt(v('grupo'), 40), revisar: txt(v('revisar'), 300), tc: ent(v('tc')), notas: txt(v('notas'), 1000),
    precio_lista_al_cierre: ent(v('precio_lista_al_cierre')),
    tipo_inversion: txt(v('tipo_inversion'), 40), ciudad: txt(v('ciudad'), 80), profesion: txt(v('profesion'), 80)};
}
const CUOTA_SQL = 'INSERT INTO cuotas (venta_id,n,concepto,fecha,monto,pagado,fecha_pago,monto_pagado,notas) VALUES (?,?,?,?,?,?,?,?,?)';
const cuotaStmt = (db, vid, i, c) => db.prepare(CUOTA_SQL).bind(vid, i, txt(c.concepto, 40) || 'Cuota', fec(c.fecha), ent(c.monto) || 0,
  c.pagado ? 1 : 0, c.pagado ? (fec(c.fecha_pago) || fec(c.fecha)) : null, c.pagado ? (ent(c.monto_pagado ?? c.monto) || 0) : 0, txt(c.notas, 200));

// Comisiones según parámetros: gerente comercial, asesor, empresa (resto del total), intermediario externo y referidor.
async function generarComisiones(db, vid, P, vendedores) {
  const v = await db.prepare('SELECT * FROM ventas WHERE id=?').bind(vid).first();
  if (!v || !v.precio_cerrado) return;
  await db.prepare("DELETE FROM comisiones WHERE venta_id=? AND estado!='pagada'").bind(vid).run();
  const pagadas = (await db.prepare("SELECT rol FROM comisiones WHERE venta_id=? AND estado='pagada'").bind(vid).all()).results.map(r => r.rol);
  const pctV = (nombre, tipo, def) => { const x = vendedores.find(z => z.nombre === nombre && (!tipo || z.tipo === tipo)); return x && x.pct != null && x.pct !== '' ? Number(x.pct) : def; };
  const pn = k => (P[k] === '' || P[k] == null || isNaN(Number(P[k])) ? null : Number(P[k]));
  const L = [], gte = pn('com_gerente'), tot = pn('com_total'), ase = v.asesor ? pctV(v.asesor, 'asesor', pn('com_asesor')) : null;
  if (gte != null) L.push(['gerente', P.nombre_gerente || 'Gerencia comercial', gte]);
  if (v.asesor) L.push(['asesor', v.asesor, ase]);
  if (tot != null && gte != null && (ase != null || !v.asesor)) L.push(['empresa', P.nombre_empresa || 'Empresa', Math.max(0, +(tot - gte - (ase || 0)).toFixed(4))]);
  if (v.intermediario) L.push(['intermediario', v.intermediario, pctV(v.intermediario, 'intermediario', pn('com_intermediario'))]);
  if (v.referidor) L.push(['referidor', v.referidor, pctV(v.referidor, 'referidor', pn('com_referidor'))]);
  const t = ahora(), q = L.filter(x => !pagadas.includes(x[0])).map(([rol, ben, pct]) => db.prepare('INSERT INTO comisiones (venta_id,rol,beneficiario,pct,base,monto,moneda,estado,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(vid, rol, ben, pct, v.precio_cerrado, pct == null ? null : Math.round(v.precio_cerrado * pct / 100), v.moneda || 'PYG', 'pendiente', t, t));
  if (q.length) await db.batch(q);
}

export async function onRequest(ctx) {
  const { request: req, env, params } = ctx;
  const db = env.DB;
  if (!db) return err('Falta la base de datos (binding DB)', 500);
  if (!LISTO) { const Q = SCHEMA.split(';').map(q => q.trim()).filter(Boolean);
    try { await db.batch(Q.map(q => db.prepare(q))); } catch (e) { for (const q of Q) { try { await db.prepare(q).run(); } catch (e2) { /* índice sobre columna que se agrega abajo */ } } }
    for (const a of ALTERS) { try { await db.prepare(a).run(); } catch (e) { /* ya existe */ } }
    for (const q of Q) { try { await db.prepare(q).run(); } catch (e) { } }
    LISTO = true; }
  const ruta = '/' + [].concat(params.path || []).join('/');
  const m = req.method;
  let body = {};
  if (m === 'POST' || m === 'PUT') { try { body = await req.json(); } catch (e) { body = {}; } }
  let mm;

  try {
    // ---------- PÚBLICO ----------
    if (m === 'GET' && ruta === '/public') {
      const { results } = await db.prepare('SELECT * FROM unidades ORDER BY grupo,orden').all();
      const unidades = results.filter(u => !(PROXIMAS && PROXIMAS.test(u.id))).map(u => { const ver = u.estado === 'libre' && u.mostrar_precio; const o = { id: u.id, tip: u.tip, m2: u.m2, estado: publico(u.estado), precio: ver ? u.precio_lista : null, contado: ver ? u.precio_contado ?? null : null, oculto: !u.mostrar_precio };
        if (u.piso != null) { o.piso = u.piso; o.pos = u.pos; } return o; });
      const act = results.reduce((a, u) => (u.updated_at > a ? u.updated_at : a), '');
      return json({ unidades, actualizado: act }, 200, { 'cache-control': 'public, max-age=15' });
    }
    if (m === 'POST' && ruta === '/evento') {
      const tipo = body.tipo === 'consulta' ? 'consulta' : 'vista', u = txt(body.unidad, 16);
      if (!ID.test(u)) return err('unidad inválida');
      await db.prepare('INSERT INTO eventos (ts,tipo,unidad,origen) VALUES (?,?,?,?)').bind(ahora(), tipo, u, txt(body.origen, 40)).run();
      return json({ ok: true });
    }
    if (m === 'POST' && ruta === '/consulta') {
      const nombre = txt(body.nombre, 80), tel = txt(body.telefono, 30).replace(/[^\d+ ]/g, '');
      if (!nombre || tel.replace(/\D/g, '').length < 6) return err('Faltan nombre y teléfono');
      if (body.web) return json({ ok: true });                                  // campo trampa anti-bots
      const rec = await db.prepare("SELECT COUNT(*) n FROM consultas WHERE telefono=? AND ts > datetime('now','-1 hour')").bind(tel).first();
      if (rec && rec.n >= 5) return err('Ya recibimos tus consultas, te contactamos en breve.', 429);
      const u = txt(body.unidad, 16), t = ahora();
      await db.batch([
        db.prepare('INSERT INTO consultas (ts,nombre,telefono,email,unidad,intencion,origen,estado,notas,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(t, nombre, tel, txt(body.email, 80), ID.test(u) ? u : '', txt(body.intencion, 60), txt(body.origen, 40), 'nueva', '', t),
        ...(ID.test(u) ? [db.prepare('INSERT INTO eventos (ts,tipo,unidad,origen) VALUES (?,?,?,?)').bind(t, 'consulta', u, txt(body.origen, 40))] : [])]);
      return json({ ok: true });
    }
    if (m === 'GET' && (mm = ruta.match(/^\/inmobiliaria\/([a-z0-9-]{1,40})$/))) {
      const b = await db.prepare('SELECT nombre, whatsapp FROM inmobiliarias WHERE slug=? AND activo=1').bind(mm[1]).first();
      return b ? json(b, 200, { 'cache-control': 'public, max-age=300' }) : err('No encontrada', 404);
    }

    // ---------- ACCESO ----------
    if (m === 'GET' && ruta === '/estado') {
      const [n, u] = await db.batch([db.prepare('SELECT COUNT(*) n FROM usuarios'), db.prepare('SELECT COUNT(*) n FROM unidades')]);
      return json({ necesitaSetup: !n.results[0].n, unidades: u.results[0].n });
    }
    if (m === 'POST' && ruta === '/setup') {
      const n = await db.prepare('SELECT COUNT(*) n FROM usuarios').first();
      if (n && n.n > 0) return err('Ya hay un administrador. Iniciá sesión.', 403);
      return await crearUsuario(db, body, 'setup');
    }
    if (m === 'POST' && ruta === '/login') {
      const email = txt(body.email, 120).toLowerCase();
      const u = await db.prepare('SELECT * FROM usuarios WHERE email=?').bind(email).first();
      if (!u || !igual(await pbkdf2(String(body.password || ''), u.salt), u.hash)) { await new Promise(r => setTimeout(r, 600)); return err('Email o contraseña incorrectos', 401); }
      const token = rnd(32), exp = new Date(Date.now() + 30 * 864e5).toISOString();
      await db.batch([db.prepare('INSERT INTO sesiones (token,email,exp) VALUES (?,?,?)').bind(token, email, exp), db.prepare('DELETE FROM sesiones WHERE exp<?').bind(ahora())]);
      return json({ token, nombre: u.nombre, email });
    }

    // ---------- ADMIN ----------
    const yo = await usuarioDe(req, db);
    if (ruta === '/logout' && m === 'POST') { const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''); await db.prepare('DELETE FROM sesiones WHERE token=?').bind(t).run(); return json({ ok: true }); }
    if (!ruta.startsWith('/admin/')) return err('No encontrado', 404);
    if (!yo) return err('Sesión vencida. Volvé a iniciar sesión.', 401);

    if (m === 'GET' && ruta === '/admin/todo') {
      const [u, v, c, e, d, q, b, h, us, vd, co, pa] = await db.batch([
        db.prepare('SELECT * FROM unidades ORDER BY grupo,orden'),
        db.prepare('SELECT * FROM ventas WHERE activo=1 ORDER BY unidad_id'),
        db.prepare('SELECT c.* FROM cuotas c JOIN ventas v ON v.id=c.venta_id AND v.activo=1 ORDER BY c.fecha,c.n'),
        db.prepare("SELECT unidad, tipo, COUNT(*) n, MAX(ts) ultimo FROM eventos WHERE ts > datetime('now','-90 days') GROUP BY unidad,tipo"),
        db.prepare("SELECT substr(ts,1,10) dia, tipo, COUNT(*) n FROM eventos WHERE ts > datetime('now','-400 days') GROUP BY dia,tipo"),
        db.prepare('SELECT * FROM consultas ORDER BY id DESC LIMIT 2000'),
        db.prepare("SELECT i.*, (SELECT COUNT(*) FROM eventos e WHERE e.origen=i.slug AND e.tipo='vista') vistas, (SELECT COUNT(*) FROM consultas q WHERE q.origen=i.slug) consultas FROM inmobiliarias i ORDER BY creado"),
        db.prepare('SELECT * FROM historial ORDER BY id DESC LIMIT 400'),
        db.prepare('SELECT email, nombre, creado FROM usuarios ORDER BY creado'),
        db.prepare('SELECT * FROM vendedores ORDER BY tipo, nombre'),
        db.prepare('SELECT k.* FROM comisiones k JOIN ventas v ON v.id=k.venta_id AND v.activo=1 ORDER BY k.venta_id, k.id'),
        db.prepare('SELECT p.* FROM pagos p JOIN ventas v ON v.id=p.venta_id AND v.activo=1 ORDER BY p.fecha DESC, p.id DESC')]);
      const anuladas = await db.prepare("SELECT id, unidad_id, cliente, precio_cerrado, moneda, updated_at FROM ventas WHERE activo=0 AND updated_at > datetime('now','-400 days') ORDER BY updated_at DESC LIMIT 300").all();
      return json({ yo, unidades: u.results, ventas: v.results, cuotas: c.results, eventos: e.results, porDia: d.results, consultas: q.results, inmobiliarias: b.results, historial: h.results, usuarios: us.results,
        vendedores: vd.results, comisiones: co.results, pagos: pa.results, anuladas: anuladas.results, parametros: await parametros(db) });
    }

    if (m === 'GET' && ruta === '/admin/iniciales') return json(INICIALES);
    if (m === 'POST' && ruta === '/admin/importar') {
      const L = Array.isArray(body.unidades) ? body.unidades : [];
      if (!L.length || L.length > 3000) return err('Lista de unidades vacía o demasiado grande');
      const n = await db.prepare('SELECT COUNT(*) n FROM unidades').first();
      if (n.n && !body.reemplazar && !body.actualizar) return err('Ya hay unidades cargadas. Confirmá si querés reemplazarlas.', 409);
      const t = ahora(), q = [];
      if (body.reemplazar) q.push(db.prepare('DELETE FROM unidades'));
      for (const x of L) {
        const id = txt(x.id, 16); if (!ID.test(id)) return err('Unidad con identificador inválido: ' + id);
        const est = ESTADOS.includes(x.estado) ? x.estado : 'libre';
        q.push(db.prepare('INSERT INTO unidades (id,grupo,orden,tip,m2,estado,precio_lista,precio_contado,mostrar_precio,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)' + (body.actualizar ? ' ON CONFLICT(id) DO UPDATE SET grupo=excluded.grupo, orden=excluded.orden, tip=excluded.tip, m2=excluded.m2, estado=excluded.estado, precio_lista=excluded.precio_lista, precio_contado=excluded.precio_contado, updated_at=excluded.updated_at' : ''))
          .bind(id, txt(x.grupo, 60), Math.round(Number(x.orden) || 0), txt(x.tip, 30), Number(x.m2) || null, est, ent(x.precio_lista), ent(x.precio_contado), x.mostrar_precio === 0 ? 0 : 1, t));
      }
      for (let i = 0; i < q.length; i += 90) await db.batch(q.slice(i, i + 90));
      await log(db, yo.email, body.actualizar ? 'lista de precios' : 'importar', { unidades: L.length, reemplazo: !!body.reemplazar });
      return json({ ok: true, n: L.length });
    }

    // Importación de la planilla de la gerencia comercial (se arma en el navegador y llega acá ya estructurada)
    if (m === 'POST' && ruta === '/admin/importar-excel') {
      const U = Array.isArray(body.unidades) ? body.unidades : [], V = Array.isArray(body.ventas) ? body.ventas : [], VD = Array.isArray(body.vendedores) ? body.vendedores : [];
      if (!U.length || U.length > 3000 || V.length > 2000) return err('Planilla vacía o demasiado grande');
      const t = ahora(), q = [];
      for (const x of U) {
        const id = txt(x.id, 16); if (!ID.test(id)) return err('Unidad con identificador inválido: ' + id);
        const est = ESTADOS.includes(x.estado) ? x.estado : 'libre';
        q.push(db.prepare(`INSERT INTO unidades (id,grupo,orden,tip,m2,estado,precio_lista,precio_contado,precio_obra,precio_preventa,usd_obra,mostrar_precio,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?)
          ON CONFLICT(id) DO UPDATE SET m2=COALESCE(excluded.m2,m2), estado=excluded.estado, precio_lista=excluded.precio_lista, precio_contado=excluded.precio_contado, precio_obra=excluded.precio_obra, precio_preventa=excluded.precio_preventa, usd_obra=excluded.usd_obra, updated_at=excluded.updated_at`)
          .bind(id, txt(x.grupo, 60), Math.round(Number(x.orden) || 0), txt(x.tip, 30), num(x.m2), est, ent(x.precio_lista), ent(x.precio_contado), ent(x.precio_obra), ent(x.precio_preventa), num(x.usd_obra), t));
      }
      for (let i = 0; i < q.length; i += 90) await db.batch(q.slice(i, i + 90));
      // equipo comercial
      const exist = (await db.prepare('SELECT nombre, tipo FROM vendedores').all()).results;
      const nv = VD.filter(x => txt(x.nombre, 80) && !exist.some(e => e.nombre.toLowerCase() === txt(x.nombre, 80).toLowerCase() && e.tipo === x.tipo));
      if (nv.length) await db.batch(nv.map(x => db.prepare('INSERT INTO vendedores (nombre,tipo,empresa,telefono,email,pct,activo,creado) VALUES (?,?,?,?,?,?,1,?)').bind(txt(x.nombre, 80), TIPOS_VEND.includes(x.tipo) ? x.tipo : 'asesor', txt(x.empresa, 80), '', '', null, t)));
      // ventas
      if (body.reemplazarVentas) await db.prepare('UPDATE ventas SET activo=0, updated_at=? WHERE activo=1').bind(t).run();
      const P = await parametros(db), vendedores = (await db.prepare('SELECT * FROM vendedores').all()).results;
      let nV = 0;
      for (const x of V) {
        const id = txt(x.unidad_id, 16); if (!ID.test(id)) continue;
        const c = camposVenta(x);
        if (!['reservado', 'senado', 'vendido', 'bloqueado'].includes(c.estado)) continue;
        await db.prepare('UPDATE ventas SET activo=0, updated_at=? WHERE unidad_id=? AND activo=1').bind(t, id).run();
        const r = await db.prepare(`INSERT INTO ventas (unidad_id,estado,cliente,documento,telefono,email,fecha,precio_cerrado,vendedor,notas,activo,created_at,updated_at,creado_por,moneda,modalidad,monto_reserva,moneda_reserva,fecha_contrato,asesor,intermediario,referidor,canal,forma_pago,grupo,revisar,tc,precio_lista_al_cierre)
          VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(id, c.estado, c.cliente, c.documento, c.telefono, c.email, c.fecha, c.precio_cerrado, c.asesor, c.notas, t, t, yo.email + ' (planilla)', c.moneda, c.modalidad, c.monto_reserva, c.moneda_reserva, c.fecha_contrato, c.asesor, c.intermediario, c.referidor, c.canal, c.forma_pago, c.grupo, c.revisar, c.tc, c.precio_lista_al_cierre).run();
        const vid = r.meta.last_row_id;
        await perfil(db, vid, c);
        const C = Array.isArray(x.cuotas) ? x.cuotas : [];
        if (C.length) await db.batch(C.map((k, i) => cuotaStmt(db, vid, i + 1, k)));
        if (c.precio_cerrado) await generarComisiones(db, vid, P, vendedores);
        nV++;
      }
      await log(db, yo.email, 'importar planilla', { unidades: U.length, ventas: nV, vendedores: nv.length, archivo: txt(body.archivo, 120) });
      return json({ ok: true, unidades: U.length, ventas: nV, vendedores: nv.length });
    }

    if (m === 'POST' && ruta === '/admin/precios') {
      const L = Array.isArray(body.cambios) ? body.cambios : [];
      if (!L.length || L.length > 3000) return err('No hay precios para actualizar');
      const t = ahora(), q = [];
      for (const x of L) {
        const id = txt(x.id, 16), pr = ent(x.precio);
        if (!ID.test(id) || !(pr >= 0)) return err('Precio inválido en la unidad ' + id);
        const extra = ['precio_preventa', 'precio_obra', 'precio_contado', 'usd_obra'].filter(k => x[k] !== undefined);
        q.push(db.prepare(`UPDATE unidades SET precio_lista=?${extra.map(k => `, ${k}=?`).join('')}, updated_at=? WHERE id=?`).bind(pr, ...extra.map(k => k === 'usd_obra' ? num(x[k]) : ent(x[k])), t, id));
      }
      for (let i = 0; i < q.length; i += 90) await db.batch(q.slice(i, i + 90));
      await log(db, yo.email, 'ajuste masivo de precios', { unidades: L.length, detalle: txt(body.detalle, 200) });
      return json({ ok: true, n: L.length });
    }

    if (m === 'PUT' && (mm = ruta.match(/^\/admin\/unidad\/([\w.-]{1,16})$/))) {
      const id = mm[1], u = await db.prepare('SELECT * FROM unidades WHERE id=?').bind(id).first();
      if (!u) return err('Unidad inexistente', 404);
      const est = body.estado !== undefined ? String(body.estado) : u.estado;
      if (!ESTADOS.includes(est)) return err('Estado inválido');
      const pick = k => (body[k] !== undefined ? ent(body[k]) : u[k] ?? null);
      const precio = pick('precio_lista'), pc = pick('precio_contado'), po = pick('precio_obra'), pp = pick('precio_preventa');
      if ([precio, pc, po, pp].some(x => x !== null && !(x >= 0))) return err('Precio inválido');
      const mp = body.mostrar_precio !== undefined ? (body.mostrar_precio ? 1 : 0) : u.mostrar_precio;
      await db.prepare('UPDATE unidades SET estado=?, precio_lista=?, precio_contado=?, precio_obra=?, precio_preventa=?, mostrar_precio=?, updated_at=? WHERE id=?').bind(est, precio, pc, po, pp, mp, ahora(), id).run();
      if (est === 'libre' && u.estado !== 'libre') await db.prepare('UPDATE ventas SET activo=0, updated_at=? WHERE unidad_id=? AND activo=1').bind(ahora(), id).run();
      if (est !== u.estado && ['reservado', 'senado', 'vendido'].includes(est)) await db.prepare('UPDATE ventas SET estado=?, updated_at=? WHERE unidad_id=? AND activo=1').bind(est, ahora(), id).run();
      await log(db, yo.email, 'unidad', { id, de: { estado: u.estado, precio: u.precio_lista }, a: { estado: est, precio }, nota: txt(body.nota, 200) });
      return json({ ok: true });
    }

    if (m === 'POST' && ruta === '/admin/venta') {
      const id = txt(body.unidad_id, 16), u = await db.prepare('SELECT * FROM unidades WHERE id=?').bind(id).first();
      if (!u) return err('Unidad inexistente', 404);
      const c = camposVenta(body);
      if (!['reservado', 'senado', 'vendido'].includes(c.estado)) return err('Estado de venta inválido');
      if (!c.cliente) return err('Falta el nombre del cliente');
      if (!(c.precio_cerrado > 0)) return err('Falta el precio cerrado');
      const cuotas = Array.isArray(body.cuotas) ? body.cuotas : [];
      const t = ahora();
      await db.prepare('UPDATE ventas SET activo=0, updated_at=? WHERE unidad_id=? AND activo=1').bind(t, id).run();
      const r = await db.prepare(`INSERT INTO ventas (unidad_id,estado,cliente,documento,telefono,email,fecha,precio_cerrado,vendedor,notas,activo,created_at,updated_at,creado_por,moneda,modalidad,monto_reserva,moneda_reserva,fecha_contrato,asesor,intermediario,referidor,canal,forma_pago,grupo,revisar,tc,precio_lista_al_cierre)
        VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(id, c.estado, c.cliente, c.documento, c.telefono, c.email, c.fecha || t.slice(0, 10), c.precio_cerrado, c.asesor, c.notas, t, t, yo.email, c.moneda, c.modalidad, c.monto_reserva, c.moneda_reserva, c.fecha_contrato, c.asesor, c.intermediario, c.referidor, c.canal, c.forma_pago, c.grupo, c.revisar, c.tc, c.precio_lista_al_cierre ?? u.precio_lista).run();
      const vid = r.meta.last_row_id;
      await perfil(db, vid, c);
      if (cuotas.length) await db.batch(cuotas.map((k, i) => cuotaStmt(db, vid, i + 1, k)));
      await db.prepare('UPDATE unidades SET estado=?, updated_at=? WHERE id=?').bind(c.estado, t, id).run();
      await generarComisiones(db, vid, await parametros(db), (await db.prepare('SELECT * FROM vendedores').all()).results);
      await log(db, yo.email, 'venta', { unidad: id, estado: c.estado, cliente: c.cliente, precio: c.precio_cerrado, moneda: c.moneda, cuotas: cuotas.length });
      return json({ ok: true, id: vid });
    }
    if (m === 'PUT' && (mm = ruta.match(/^\/admin\/venta\/(\d+)$/))) {
      const v = await db.prepare('SELECT * FROM ventas WHERE id=? AND activo=1').bind(mm[1]).first();
      if (!v) return err('Operación inexistente', 404);
      const c = camposVenta(body, v);
      if (!['reservado', 'senado', 'vendido', 'bloqueado'].includes(c.estado)) return err('Estado de venta inválido');
      if (!c.cliente) return err('Falta el nombre del cliente');
      const t = ahora();
      await db.prepare(`UPDATE ventas SET estado=?, cliente=?, documento=?, telefono=?, email=?, fecha=?, precio_cerrado=?, vendedor=?, notas=?, moneda=?, modalidad=?, monto_reserva=?, moneda_reserva=?, fecha_contrato=?, asesor=?, intermediario=?, referidor=?, canal=?, forma_pago=?, grupo=?, revisar=?, tc=?, updated_at=? WHERE id=?`)
        .bind(c.estado, c.cliente, c.documento, c.telefono, c.email, c.fecha, c.precio_cerrado, c.asesor, c.notas, c.moneda, c.modalidad, c.monto_reserva, c.moneda_reserva, c.fecha_contrato, c.asesor, c.intermediario, c.referidor, c.canal, c.forma_pago, c.grupo, c.revisar, c.tc, t, v.id).run();
      await perfil(db, v.id, c);
      if (Array.isArray(body.cuotas)) {   // reemplaza el plan: las cuotas con cobros se conservan
        const conPago = (await db.prepare('SELECT id FROM cuotas WHERE venta_id=? AND (pagado=1 OR monto_pagado>0)').bind(v.id).all()).results.map(r => r.id);
        await db.prepare(`DELETE FROM cuotas WHERE venta_id=? AND NOT (pagado=1 OR monto_pagado>0)`).bind(v.id).run();
        const nuevas = body.cuotas.filter(k => !k.id || !conPago.includes(+k.id));
        const base = conPago.length;
        if (nuevas.length) await db.batch(nuevas.map((k, i) => cuotaStmt(db, v.id, base + i + 1, k)));
        // renumerar por fecha
        const todas = (await db.prepare('SELECT id FROM cuotas WHERE venta_id=? ORDER BY fecha IS NULL, fecha, id').bind(v.id).all()).results;
        if (todas.length) await db.batch(todas.map((k, i) => db.prepare('UPDATE cuotas SET n=? WHERE id=?').bind(i + 1, k.id)));
        for (const k of body.cuotas.filter(k => k.id && conPago.includes(+k.id))) await db.prepare('UPDATE cuotas SET concepto=?, fecha=?, monto=? WHERE id=?').bind(txt(k.concepto, 40) || 'Cuota', fec(k.fecha), ent(k.monto) || 0, +k.id).run();
      }
      if (c.estado !== v.estado) await db.prepare('UPDATE unidades SET estado=?, updated_at=? WHERE id=?').bind(c.estado, t, v.unidad_id).run();
      if (body.recalcularComisiones || c.precio_cerrado !== v.precio_cerrado || c.asesor !== v.asesor || c.intermediario !== v.intermediario || c.referidor !== v.referidor || c.moneda !== v.moneda)
        await generarComisiones(db, v.id, await parametros(db), (await db.prepare('SELECT * FROM vendedores').all()).results);
      await log(db, yo.email, 'editar venta', { unidad: v.unidad_id, cliente: c.cliente, estado: c.estado, precio: c.precio_cerrado });
      return json({ ok: true });
    }
    if (m === 'POST' && (mm = ruta.match(/^\/admin\/venta\/(\d+)\/anular$/))) {
      const v = await db.prepare('SELECT * FROM ventas WHERE id=? AND activo=1').bind(mm[1]).first();
      if (!v) return err('Venta inexistente', 404);
      const nota = txt(body.motivo, 200);
      await db.batch([db.prepare('UPDATE ventas SET activo=0, notas=?, updated_at=? WHERE id=?').bind(((v.notas ? v.notas + ' · ' : '') + 'ANULADA: ' + nota).slice(0, 1000), ahora(), v.id), db.prepare("UPDATE unidades SET estado='libre', updated_at=? WHERE id=?").bind(ahora(), v.unidad_id)]);
      await log(db, yo.email, 'anular', { unidad: v.unidad_id, cliente: v.cliente, motivo: nota });
      return json({ ok: true });
    }
    if (m === 'POST' && (mm = ruta.match(/^\/admin\/venta\/(\d+)\/comisiones$/))) {
      const v = await db.prepare('SELECT id FROM ventas WHERE id=? AND activo=1').bind(mm[1]).first();
      if (!v) return err('Operación inexistente', 404);
      await generarComisiones(db, v.id, await parametros(db), (await db.prepare('SELECT * FROM vendedores').all()).results);
      return json({ ok: true });
    }

    // ---- cobranzas ----
    if (m === 'POST' && ruta === '/admin/pago') {
      const c = await db.prepare('SELECT c.*, v.moneda FROM cuotas c JOIN ventas v ON v.id=c.venta_id WHERE c.id=?').bind(ent(body.cuota_id)).first();
      if (!c) return err('Cuota inexistente', 404);
      const monto = ent(body.monto), f = fec(body.fecha) || ahora().slice(0, 10);
      if (!(monto > 0)) return err('Falta el monto cobrado');
      const tot = (c.monto_pagado || 0) + monto;
      await db.batch([
        db.prepare('INSERT INTO pagos (venta_id,cuota_id,fecha,monto,moneda,medio,comprobante,notas,creado_por,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(c.venta_id, c.id, f, monto, c.moneda || 'PYG', txt(body.medio, 30), txt(body.comprobante, 60), txt(body.notas, 300), yo.email, ahora()),
        db.prepare("UPDATE cuotas SET monto_pagado=?, pagado=?, fecha_pago=?, notas=CASE WHEN notas='confirmar' THEN NULL ELSE notas END WHERE id=?").bind(tot, tot >= c.monto ? 1 : 0, f, c.id)]);
      await log(db, yo.email, 'cobro', { cuota: c.id, venta: c.venta_id, n: c.n, monto, fecha: f });
      return json({ ok: true });
    }
    if (m === 'DELETE' && (mm = ruta.match(/^\/admin\/pago\/(\d+)$/))) {
      const p = await db.prepare('SELECT * FROM pagos WHERE id=?').bind(mm[1]).first();
      if (!p) return err('Pago inexistente', 404);
      const c = await db.prepare('SELECT * FROM cuotas WHERE id=?').bind(p.cuota_id).first();
      const tot = Math.max(0, (c ? c.monto_pagado : 0) - p.monto);
      await db.batch([db.prepare('DELETE FROM pagos WHERE id=?').bind(p.id), ...(c ? [db.prepare('UPDATE cuotas SET monto_pagado=?, pagado=?, fecha_pago=? WHERE id=?').bind(tot, c.monto > 0 && tot >= c.monto ? 1 : 0, tot ? c.fecha_pago : null, c.id)] : [])]);
      await log(db, yo.email, 'anular cobro', { pago: p.id, venta: p.venta_id, monto: p.monto });
      return json({ ok: true });
    }
    if (m === 'PUT' && (mm = ruta.match(/^\/admin\/cuota\/(\d+)$/))) {
      const c = await db.prepare('SELECT * FROM cuotas WHERE id=?').bind(mm[1]).first();
      if (!c) return err('Cuota inexistente', 404);
      if (body.soloNotas) { await db.prepare('UPDATE cuotas SET notas=? WHERE id=?').bind(txt(body.notas, 200) || null, c.id).run(); await log(db, yo.email, 'cobro', { cuota: c.id, venta: c.venta_id, n: c.n, detalle: 'confirmada sin cobro' }); return json({ ok: true }); }
      const pag = body.pagado ? 1 : 0, mp = pag ? (ent(body.monto_pagado ?? c.monto) || 0) : 0;
      await db.prepare('UPDATE cuotas SET pagado=?, fecha_pago=?, monto_pagado=? WHERE id=?').bind(pag, pag ? (fec(body.fecha_pago) || ahora().slice(0, 10)) : null, mp, c.id).run();
      if (!pag) await db.prepare('DELETE FROM pagos WHERE cuota_id=?').bind(c.id).run();
      else if (mp > (c.monto_pagado || 0)) await db.prepare('INSERT INTO pagos (venta_id,cuota_id,fecha,monto,moneda,medio,comprobante,notas,creado_por,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(c.venta_id, c.id, fec(body.fecha_pago) || ahora().slice(0, 10), mp - (c.monto_pagado || 0), null, '', '', 'marcada como cobrada', yo.email, ahora()).run();
      await log(db, yo.email, 'cobro', { cuota: c.id, venta: c.venta_id, n: c.n, pagado: pag, monto: mp });
      return json({ ok: true });
    }

    // ---- equipo comercial ----
    if (m === 'POST' && ruta === '/admin/vendedor') {
      const nombre = txt(body.nombre, 80); if (!nombre) return err('Falta el nombre');
      const tipo = TIPOS_VEND.includes(body.tipo) ? body.tipo : 'asesor';
      if (await db.prepare('SELECT 1 FROM vendedores WHERE lower(nombre)=lower(?) AND tipo=?').bind(nombre, tipo).first()) return err('Ya existe');
      const r = await db.prepare('INSERT INTO vendedores (nombre,tipo,empresa,telefono,email,pct,activo,creado) VALUES (?,?,?,?,?,?,1,?)').bind(nombre, tipo, txt(body.empresa, 80), txt(body.telefono, 30), txt(body.email, 80), num(body.pct), ahora()).run();
      await log(db, yo.email, 'equipo', { nombre, tipo });
      return json({ ok: true, id: r.meta.last_row_id });
    }
    if (m === 'PUT' && (mm = ruta.match(/^\/admin\/vendedor\/(\d+)$/))) {
      const x = await db.prepare('SELECT * FROM vendedores WHERE id=?').bind(mm[1]).first();
      if (!x) return err('Inexistente', 404);
      const g = k => (body[k] !== undefined ? body[k] : x[k]);
      const nombre = txt(g('nombre'), 80) || x.nombre;
      await db.prepare('UPDATE vendedores SET nombre=?, tipo=?, empresa=?, telefono=?, email=?, pct=?, activo=? WHERE id=?').bind(nombre, TIPOS_VEND.includes(g('tipo')) ? g('tipo') : x.tipo, txt(g('empresa'), 80), txt(g('telefono'), 30), txt(g('email'), 80), num(g('pct')), g('activo') ? 1 : 0, x.id).run();
      if (nombre !== x.nombre) {   // renombra en las operaciones y comisiones
        const col = { asesor: 'asesor', intermediario: 'intermediario', referidor: 'referidor' }[x.tipo];
        if (col) await db.batch([db.prepare(`UPDATE ventas SET ${col}=? WHERE ${col}=?`).bind(nombre, x.nombre), db.prepare('UPDATE comisiones SET beneficiario=? WHERE beneficiario=? AND rol=?').bind(nombre, x.nombre, x.tipo)]);
      }
      await log(db, yo.email, 'equipo', { nombre, cambio: body });
      return json({ ok: true });
    }

    // ---- comisiones ----
    if (m === 'PUT' && (mm = ruta.match(/^\/admin\/comision\/(\d+)$/))) {
      const k = await db.prepare('SELECT * FROM comisiones WHERE id=?').bind(mm[1]).first();
      if (!k) return err('Comisión inexistente', 404);
      const pct = body.pct !== undefined ? num(body.pct) : k.pct;
      const monto = body.monto !== undefined ? ent(body.monto) : (body.pct !== undefined ? (pct == null ? null : Math.round(k.base * pct / 100)) : k.monto);
      const est = ['pendiente', 'pagada'].includes(body.estado) ? body.estado : k.estado;
      await db.prepare('UPDATE comisiones SET pct=?, monto=?, estado=?, fecha_pago=?, notas=?, beneficiario=?, updated_at=? WHERE id=?')
        .bind(pct, monto, est, est === 'pagada' ? (fec(body.fecha_pago) || k.fecha_pago || ahora().slice(0, 10)) : null, body.notas !== undefined ? txt(body.notas, 300) : k.notas, body.beneficiario !== undefined ? txt(body.beneficiario, 80) : k.beneficiario, ahora(), k.id).run();
      await log(db, yo.email, 'comisión', { venta: k.venta_id, rol: k.rol, beneficiario: k.beneficiario, estado: est, monto });
      return json({ ok: true });
    }

    // ---- parámetros ----
    if (m === 'PUT' && ruta === '/admin/parametros') {
      const L = Object.entries(body || {}).filter(([k]) => k in PARAM_DEF);
      if (!L.length) return err('Sin cambios');
      await db.batch(L.map(([k, v]) => db.prepare('INSERT INTO parametros (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k, txt(v, 200))));
      await log(db, yo.email, 'parámetros', Object.fromEntries(L));
      return json({ ok: true });
    }

    if (m === 'PUT' && (mm = ruta.match(/^\/admin\/consulta\/(\d+)$/))) {
      const c = await db.prepare('SELECT * FROM consultas WHERE id=?').bind(mm[1]).first();
      if (!c) return err('Consulta inexistente', 404);
      const est = body.estado !== undefined ? String(body.estado) : c.estado;
      if (!EST_CONSULTA.includes(est)) return err('Estado inválido');
      await db.prepare('UPDATE consultas SET estado=?, notas=?, updated_at=? WHERE id=?').bind(est, body.notas !== undefined ? txt(body.notas, 1000) : c.notas, ahora(), c.id).run();
      if (est !== c.estado) await log(db, yo.email, 'consulta', { id: c.id, nombre: c.nombre, de: c.estado, a: est });
      return json({ ok: true });
    }

    if (m === 'POST' && ruta === '/admin/inmobiliaria') {
      const nombre = txt(body.nombre, 60); if (!nombre) return err('Falta el nombre de la inmobiliaria');
      let slug = slugify(nombre) || 'inmo'; const ex = await db.prepare('SELECT COUNT(*) n FROM inmobiliarias WHERE slug LIKE ?').bind(slug + '%').first();
      if (ex.n) slug += '-' + (ex.n + 1);
      await db.prepare('INSERT INTO inmobiliarias (slug,nombre,whatsapp,activo,creado) VALUES (?,?,?,1,?)').bind(slug, nombre, txt(body.whatsapp, 20).replace(/\D/g, ''), ahora()).run();
      await log(db, yo.email, 'inmobiliaria', { slug, nombre });
      return json({ ok: true, slug });
    }
    if (m === 'PUT' && (mm = ruta.match(/^\/admin\/inmobiliaria\/([a-z0-9-]{1,40})$/))) {
      const b = await db.prepare('SELECT * FROM inmobiliarias WHERE slug=?').bind(mm[1]).first();
      if (!b) return err('Inmobiliaria inexistente', 404);
      await db.prepare('UPDATE inmobiliarias SET nombre=?, whatsapp=?, activo=? WHERE slug=?').bind(body.nombre !== undefined ? txt(body.nombre, 60) : b.nombre, body.whatsapp !== undefined ? txt(body.whatsapp, 20).replace(/\D/g, '') : b.whatsapp, body.activo !== undefined ? (body.activo ? 1 : 0) : b.activo, b.slug).run();
      await log(db, yo.email, 'inmobiliaria', { slug: b.slug, cambio: body });
      return json({ ok: true });
    }

    if (m === 'POST' && ruta === '/admin/usuario') return await crearUsuario(db, body, yo.email);
    if (m === 'PUT' && ruta === '/admin/password') {
      const u = await db.prepare('SELECT * FROM usuarios WHERE email=?').bind(yo.email).first();
      if (!igual(await pbkdf2(String(body.actual || ''), u.salt), u.hash)) return err('La contraseña actual no coincide', 401);
      if (String(body.nueva || '').length < 10) return err('La nueva contraseña debe tener al menos 10 caracteres');
      const salt = rnd(16);
      await db.prepare('UPDATE usuarios SET salt=?, hash=? WHERE email=?').bind(salt, await pbkdf2(String(body.nueva), salt), yo.email).run();
      await log(db, yo.email, 'password', 'cambio de contraseña');
      return json({ ok: true });
    }
    return err('No encontrado', 404);
  } catch (e) {
    return err('Error del servidor: ' + (e && e.message || e), 500);
  }
}

async function crearUsuario(db, body, quien) {
  const email = txt(body.email, 120).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Email inválido');
  if (String(body.password || '').length < 10) return err('La contraseña debe tener al menos 10 caracteres');
  if (await db.prepare('SELECT 1 FROM usuarios WHERE email=?').bind(email).first()) return err('Ese email ya existe');
  const salt = rnd(16);
  await db.prepare('INSERT INTO usuarios (email,nombre,salt,hash,creado) VALUES (?,?,?,?,?)').bind(email, txt(body.nombre, 60), salt, await pbkdf2(String(body.password), salt), ahora()).run();
  await log(db, quien, 'usuario', { email });
  return json({ ok: true });
}
