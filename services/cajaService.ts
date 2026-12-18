import { supabase } from '@/lib/supabase';
import { hoyLima } from '@/lib/formato';
import type {
  TurnoCaja,
  TurnoNombre,
  ResumenTurno,
  CierreTurnoResultado,
  MetodoPago,
  MovimientoCaja,
  MovimientoExport,
  Producto,
  PagoInput,
  ItemVentaInput,
  ResumenPeriodoFila,
} from '@/types';

const LIMITE_MOVIMIENTOS = 300;

// ---------- Turnos ----------

/** Turno ABIERTO actual del gimnasio (null si no hay). */
export async function turnoAbierto(gymId: string): Promise<TurnoCaja | null> {
  const { data, error } = await supabase
    .from('turnos_caja')
    .select('id, gym_id, turno, fecha, estado, abierto_por, abierto_at, fondo_inicial')
    .eq('gym_id', gymId)
    .eq('estado', 'ABIERTO')
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as unknown as TurnoCaja | null;
}

export async function abrirTurno(turno: TurnoNombre, fondoInicial: number): Promise<string> {
  const { data, error } = await supabase.rpc('abrir_turno', {
    p_turno: turno,
    p_fondo_inicial: fondoInicial,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

/** Determina el turno operativo actual ('Mañana' antes de las 14:00, 'Tarde' desde las 14:00) según hora de Lima. */
export function turnoSegunHoraLima(): TurnoNombre {
  try {
    const horaStr = new Date().toLocaleTimeString('en-GB', {
      timeZone: 'America/Lima',
      hour: '2-digit',
      hour12: false,
    });
    const hora = parseInt(horaStr, 10);
    return !Number.isNaN(hora) && hora < 14 ? 'Mañana' : 'Tarde';
  } catch {
    return 'Tarde';
  }
}

/** Garantiza que exista un turno abierto; si no hay ninguno, lo abre automáticamente con S/ 0. */
export async function asegurarTurnoAbierto(gymId: string): Promise<TurnoCaja> {
  const existente = await turnoAbierto(gymId);
  if (existente) return existente;

  try {
    await abrirTurno(turnoSegunHoraLima(), 0);
  } catch {
    // Otro usuario pudo haberlo abierto simultáneamente
  }

  const abierto = await turnoAbierto(gymId);
  if (!abierto) {
    throw new Error('No se pudo iniciar la caja de hoy automáticamente');
  }
  return abierto;
}

/** Arqueo teórico y totales por método, calculados en la BD (con respaldo local si otro recepcionista abrió el turno). */
export async function resumenTurno(turnoId: string, fondoInicialFallback = 0): Promise<ResumenTurno> {
  const { data, error } = await supabase.rpc('resumen_turno', { p_turno_id: turnoId });
  if (error) throw new Error(error.message);
  if (data) return data as ResumenTurno;

  const { data: movs, error: movErr } = await supabase
    .from('movimientos_caja')
    .select('tipo, monto, metodo, estado')
    .eq('turno_id', turnoId)
    .eq('estado', 'ACTIVO');
  if (movErr) throw new Error(movErr.message);

  let ingresos_efectivo = 0;
  let egresos_efectivo = 0;
  let ingresos_yape = 0;
  let ingresos_plin = 0;
  let ingresos_tarjeta = 0;
  let total_ingresos = 0;
  let total_egresos = 0;

  for (const m of movs ?? []) {
    const monto = Number(m.monto) || 0;
    if (m.tipo === 'INGRESO') {
      total_ingresos += monto;
      if (m.metodo === 'Efectivo') ingresos_efectivo += monto;
      else if (m.metodo === 'Yape') ingresos_yape += monto;
      else if (m.metodo === 'Plin') ingresos_plin += monto;
      else if (m.metodo === 'Tarjeta') ingresos_tarjeta += monto;
    } else if (m.tipo === 'EGRESO') {
      total_egresos += monto;
      if (m.metodo === 'Efectivo') egresos_efectivo += monto;
    }
  }

  return {
    fondo_inicial: fondoInicialFallback,
    ingresos_efectivo,
    egresos_efectivo,
    efectivo_esperado: fondoInicialFallback + ingresos_efectivo - egresos_efectivo,
    ingresos_yape,
    ingresos_plin,
    ingresos_tarjeta,
    total_ingresos,
    total_egresos,
  };
}

/** Cierra el turno con el efectivo real contado por el recepcionista. */
export async function cerrarTurno(
  turnoId: string,
  efectivoReal: number,
  observaciones?: string
): Promise<CierreTurnoResultado> {
  const { data, error } = await supabase.rpc('cerrar_turno', {
    p_turno_id: turnoId,
    p_efectivo_real: efectivoReal,
    p_obs: observaciones ?? null,
  });
  if (error) throw new Error(error.message);
  return data as CierreTurnoResultado;
}

// ---------- Movimientos ----------

/** Últimos movimientos de un turno (máx. 50). */
export async function movimientosDeTurno(turnoId: string): Promise<MovimientoCaja[]> {
  const { data, error } = await supabase
    .from('movimientos_caja')
    .select('id, tipo, categoria, concepto, monto, metodo, socio_id, cliente_nombre, fecha_hora, estado, motivo_anulacion')
    .eq('turno_id', turnoId)
    .order('fecha_hora', { ascending: false })
    .limit(LIMITE_MOVIMIENTOS);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as MovimientoCaja[];
}

/** Egreso / gasto de caja chica. */
export async function registrarEgreso(
  concepto: string,
  monto: number,
  metodo: PagoInput['metodo'] = 'Efectivo'
): Promise<string> {
  const { data, error } = await supabase.rpc('registrar_egreso', {
    p_concepto: concepto,
    p_monto: monto,
    p_metodo: metodo,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

/** Soft delete: el movimiento pasa a ANULADO con motivo y responsable. */
export async function anularMovimiento(movimientoId: string, motivo: string) {
  const { error } = await supabase.rpc('anular_movimiento', {
    p_id: movimientoId,
    p_motivo: motivo,
  });
  if (error) throw new Error(error.message);
}

// ---------- POS ----------

export async function listarProductos(gymId: string, incluirInactivos = false): Promise<Producto[]> {
  let query = supabase
    .from('productos')
    .select('*')
    .eq('gym_id', gymId)
    .order('categoria')
    .order('nombre')
    .limit(100);
  if (!incluirInactivos) query = query.eq('activo', true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Producto[]).map((p) => ({
    ...p,
    costo: Number(p.costo) || 0,
  }));
}

export type DatosProducto = Pick<
  Producto,
  'nombre' | 'categoria' | 'precio' | 'stock' | 'es_servicio' | 'activo'
> & { costo?: number };

export async function crearProducto(gymId: string, prod: DatosProducto) {
  const { error } = await supabase.from('productos').insert({ ...prod, gym_id: gymId });
  if (error) {
    if (error.message.includes('costo')) {
      const { costo: _ignorado, ...sinCosto } = prod;
      void _ignorado;
      const { error: retryErr } = await supabase
        .from('productos')
        .insert({ ...sinCosto, gym_id: gymId });
      if (retryErr) throw new Error(retryErr.message);
      return;
    }
    throw new Error(error.message);
  }
}

export async function actualizarProducto(productoId: string, cambios: Partial<DatosProducto>) {
  const { error } = await supabase.from('productos').update(cambios).eq('id', productoId);
  if (error) {
    if (error.message.includes('costo')) {
      const { costo: _ignorado, ...sinCosto } = cambios;
      void _ignorado;
      const { error: retryErr } = await supabase
        .from('productos')
        .update(sinCosto)
        .eq('id', productoId);
      if (retryErr) throw new Error(retryErr.message);
      return;
    }
    throw new Error(error.message);
  }
}

/** Elimina un producto. Si tiene ventas históricas asociadas, se archiva (activo = false) para no romper auditoría. */
export async function eliminarProducto(
  productoId: string
): Promise<{ eliminado: boolean; archivado: boolean }> {
  const { error } = await supabase.from('productos').delete().eq('id', productoId);
  if (!error) {
    return { eliminado: true, archivado: false };
  }
  const { error: updErr } = await supabase
    .from('productos')
    .update({ activo: false })
    .eq('id', productoId);
  if (updErr) throw new Error(updErr.message);
  return { eliminado: false, archivado: true };
}

/** Repone existencias de un producto en el POS y actualiza opcionalmente su costo de compra. */
export async function reponerStock(
  productoId: string,
  cantidadAdicional: number,
  nuevoCosto?: number
): Promise<number> {
  const { data: prod, error: getErr } = await supabase
    .from('productos')
    .select('*')
    .eq('id', productoId)
    .single();
  if (getErr || !prod) throw new Error('Producto no encontrado');

  const nuevoStock = ((prod as Producto).stock ?? 0) + cantidadAdicional;
  const updates: Record<string, unknown> = { stock: nuevoStock };
  if (typeof nuevoCosto === 'number' && nuevoCosto >= 0) {
    updates.costo = nuevoCosto;
  }

  const { error } = await supabase.from('productos').update(updates).eq('id', productoId);
  if (error) {
    if (error.message.includes('costo')) {
      const { error: retryErr } = await supabase
        .from('productos')
        .update({ stock: nuevoStock })
        .eq('id', productoId);
      if (retryErr) throw new Error(retryErr.message);
      return nuevoStock;
    }
    throw new Error(error.message);
  }
  return nuevoStock;
}

/** Venta rápida de mostrador. Los pagos deben sumar el total. Socio opcional. */
export async function registrarVenta(
  items: ItemVentaInput[],
  pagos: PagoInput[],
  opciones: { socioId?: string; cliente?: string } = {}
): Promise<string> {
  const { data, error } = await supabase.rpc('registrar_venta', {
    p_items: items,
    p_pagos: pagos,
    p_socio_id: opciones.socioId ?? null,
    p_cliente: opciones.cliente ?? null,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function anularVenta(ventaGrupoId: string, motivo: string) {
  const { error } = await supabase.rpc('anular_venta', {
    p_venta_grupo_id: ventaGrupoId,
    p_motivo: motivo,
  });
  if (error) throw new Error(error.message);
}

export interface DesglosePlan {
  nombre: string;
  total: number;
  cantidad: number;
}

export interface DesgloseProducto {
  productoId?: string | null;
  nombre: string;
  total: number;
  unidades: number;
}

export interface AnulacionResumen {
  id: string;
  tipo: 'INGRESO' | 'EGRESO';
  concepto: string;
  monto: number;
  metodo: MetodoPago;
  motivo: string;
  fechaHora: string;
  cliente: string | null;
}

export interface TurnoDescuadreResumen {
  id: string;
  fecha: string;
  turno: TurnoNombre;
  diferencia: number;
  observaciones: string | null;
}

export interface ControlCajaResumen {
  anulaciones: AnulacionResumen[];
  totalAnulado: number;
  turnosDescuadrados: TurnoDescuadreResumen[];
}

export interface DesgloseCategoria {
  categoria: 'MEMBRESIA' | 'VENTA_PRODUCTO' | 'OTRO';
  etiqueta: string;
  total: number;
  cantidad: number;
}

export interface IngresoDiaSemana {
  diaIndex: number; // 0=Lun .. 6=Dom
  etiqueta: string;
  total: number;
  operaciones: number;
}

export interface ComparativaMeses {
  mesActualTotal: number;
  mesAnteriorTotal: number;
  diferencia: number;
  porcentajeVariacion: number;
  nombreMesActual: string;
  nombreMesAnterior: string;
  diasComparados: number;
}

export interface ResumenDiaCalendario {
  fecha: string;
  ingresos: number;
  egresos: number;
  operaciones: number;
  asistencias: number;
}

export interface DetalleDiaAdmin {
  fecha: string;
  ingresos: number;
  egresos: number;
  neto: number;
  porMetodo: Record<MetodoPago, number>;
  operacionesActivas: number;
  anulaciones: number;
  asistencias: number;
  nuevosSocios: number;
  membresias: DesglosePlan[];
  productos: DesgloseProducto[];
  movimientos: MovimientoExport[];
}

const DIAS_SEMANA_CORTOS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

function diaSemanaLima(isoFechaHora: string): number {
  const fechaLima = new Date(isoFechaHora).toLocaleDateString('en-CA', {
    timeZone: 'America/Lima',
  });
  const [y, m, d] = fechaLima.split('-').map(Number);
  if (!y || !m || !d) return 0;
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return utcDay === 0 ? 6 : utcDay - 1;
}

/** Obtiene métricas gerenciales para el dashboard de administración. */
export async function obtenerEstadisticasAdmin(
  gymId: string,
  desde: string,
  hasta: string
): Promise<{
  comparativa: ComparativaMeses;
  planes: DesglosePlan[];
  productos: DesgloseProducto[];
  categorias: DesgloseCategoria[];
  porDiaSemana: IngresoDiaSemana[];
  controlCaja: ControlCajaResumen;
}> {
  const [anioStr, mesStr, diaStr] = hoyLima().split('-');
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = Number(anioStr);
  const m = Number(mesStr) - 1;
  const diaHoy = Number(diaStr);

  const inicioMesAct = `${y}-${pad(m + 1)}-01`;
  const finMesAct = `${y}-${pad(m + 1)}-${pad(diaHoy)}`;

  const yAnt = m === 0 ? y - 1 : y;
  const mAnt = m === 0 ? 11 : m - 1;
  const inicioMesAnt = `${yAnt}-${pad(mAnt + 1)}-01`;
  const ultimoDiaAnt = new Date(Date.UTC(yAnt, mAnt + 1, 0)).getUTCDate();
  // Comparación justa a mismos días transcurridos (ej. 1..15 vs 1..15 del mes previo)
  const diaFinAnt = Math.min(diaHoy, ultimoDiaAnt);
  const finMesAnt = `${yAnt}-${pad(mAnt + 1)}-${pad(diaFinAnt)}`;

  const [resAct, resAnt, { data: movsIngresos }, { data: ventasProd }, anulRes, turnosDiffRes] =
    await Promise.all([
      resumenPeriodo(inicioMesAct, finMesAct).catch(() => []),
      resumenPeriodo(inicioMesAnt, finMesAnt).catch(() => []),
      supabase
        .from('movimientos_caja')
        .select('categoria, concepto, monto, fecha_hora')
        .eq('gym_id', gymId)
        .eq('tipo', 'INGRESO')
        .eq('estado', 'ACTIVO')
        .gte('fecha_hora', `${desde}T00:00:00-05:00`)
        .lte('fecha_hora', `${hasta}T23:59:59.999-05:00`)
        .limit(5000),
      supabase
        .from('ventas_productos')
        .select('producto_id, descripcion, cantidad, total')
        .eq('gym_id', gymId)
        .eq('estado', 'ACTIVO')
        .gte('created_at', `${desde}T00:00:00-05:00`)
        .lte('created_at', `${hasta}T23:59:59.999-05:00`),
      supabase
        .from('movimientos_caja')
        .select('id, tipo, concepto, monto, metodo, motivo_anulacion, fecha_hora, cliente_nombre')
        .eq('gym_id', gymId)
        .eq('estado', 'ANULADO')
        .gte('fecha_hora', `${desde}T00:00:00-05:00`)
        .lte('fecha_hora', `${hasta}T23:59:59.999-05:00`)
        .order('fecha_hora', { ascending: false })
        .limit(20),
      supabase
        .from('turnos_caja')
        .select('id, fecha, turno, diferencia, observaciones')
        .eq('gym_id', gymId)
        .eq('estado', 'CERRADO')
        .gte('fecha', desde)
        .lte('fecha', hasta)
        .neq('diferencia', 0)
        .order('fecha', { ascending: false })
        .limit(20),
    ]);

  const totAct = resAct.reduce(
    (acc, r) => (r.tipo === 'INGRESO' ? acc + Number(r.total || 0) : acc),
    0
  );
  const totAnt = resAnt.reduce(
    (acc, r) => (r.tipo === 'INGRESO' ? acc + Number(r.total || 0) : acc),
    0
  );
  const dif = totAct - totAnt;
  const pct =
    totAnt > 0 ? Math.round(((totAct - totAnt) / totAnt) * 100) : totAct > 0 ? 100 : 0;

  const mesesNombres = [
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Setiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
  ];
  const comparativa: ComparativaMeses = {
    mesActualTotal: totAct,
    mesAnteriorTotal: totAnt,
    diferencia: dif,
    porcentajeVariacion: pct,
    nombreMesActual: mesesNombres[m],
    nombreMesAnterior: mesesNombres[mAnt],
    diasComparados: diaHoy,
  };

  const mapaPlanes = new Map<string, { total: number; cantidad: number }>();
  const categoriasMap: Record<'MEMBRESIA' | 'VENTA_PRODUCTO' | 'OTRO', { total: number; cantidad: number }> = {
    MEMBRESIA: { total: 0, cantidad: 0 },
    VENTA_PRODUCTO: { total: 0, cantidad: 0 },
    OTRO: { total: 0, cantidad: 0 },
  };
  const semanaMap: IngresoDiaSemana[] = DIAS_SEMANA_CORTOS.map((etiqueta, diaIndex) => ({
    diaIndex,
    etiqueta,
    total: 0,
    operaciones: 0,
  }));

  for (const item of movsIngresos ?? []) {
    const monto = Number(item.monto) || 0;
    const cat: 'MEMBRESIA' | 'VENTA_PRODUCTO' | 'OTRO' =
      item.categoria === 'MEMBRESIA'
        ? 'MEMBRESIA'
        : item.categoria === 'VENTA_PRODUCTO'
        ? 'VENTA_PRODUCTO'
        : 'OTRO';
    categoriasMap[cat].total += monto;
    categoriasMap[cat].cantidad += 1;

    if (cat === 'MEMBRESIA') {
      const nombreLimpio = String(item.concepto ?? '').replace(/^Membresía\s+/i, '').trim() || 'Membresía';
      const actual = mapaPlanes.get(nombreLimpio) ?? { total: 0, cantidad: 0 };
      mapaPlanes.set(nombreLimpio, {
        total: actual.total + monto,
        cantidad: actual.cantidad + 1,
      });
    }

    if (item.fecha_hora) {
      const idxDia = diaSemanaLima(String(item.fecha_hora));
      semanaMap[idxDia].total += monto;
      semanaMap[idxDia].operaciones += 1;
    }
  }

  const planesDesglose: DesglosePlan[] = Array.from(mapaPlanes.entries())
    .map(([nombre, d]) => ({ nombre, total: d.total, cantidad: d.cantidad }))
    .sort((a, b) => b.total - a.total);

  const categoriasDesglose: DesgloseCategoria[] = [
    { categoria: 'MEMBRESIA', etiqueta: 'Membresías', ...categoriasMap.MEMBRESIA },
    { categoria: 'VENTA_PRODUCTO', etiqueta: 'Tienda / Mostrador', ...categoriasMap.VENTA_PRODUCTO },
    { categoria: 'OTRO', etiqueta: 'Otros ingresos', ...categoriasMap.OTRO },
  ];

  const mapaProds = new Map<
    string,
    { productoId: string | null; total: number; unidades: number }
  >();
  for (const v of ventasProd ?? []) {
    const prodId = (v as { producto_id?: string | null }).producto_id ?? null;
    const actual = mapaProds.get(v.descripcion) ?? {
      productoId: prodId,
      total: 0,
      unidades: 0,
    };
    mapaProds.set(v.descripcion, {
      productoId: actual.productoId ?? prodId,
      total: actual.total + (Number(v.total) || 0),
      unidades: actual.unidades + (v.cantidad || 0),
    });
  }
  const prodsDesglose: DesgloseProducto[] = Array.from(mapaProds.entries())
    .map(([nombre, d]) => ({
      productoId: d.productoId,
      nombre,
      total: d.total,
      unidades: d.unidades,
    }))
    .sort((a, b) => b.total - a.total);

  const anulaciones: AnulacionResumen[] = (anulRes.data ?? []).map((a) => ({
    id: String(a.id),
    tipo: a.tipo === 'EGRESO' ? 'EGRESO' : 'INGRESO',
    concepto: String(a.concepto ?? ''),
    monto: Number(a.monto) || 0,
    metodo: a.metodo as MetodoPago,
    motivo: String(a.motivo_anulacion ?? 'Sin motivo'),
    fechaHora: String(a.fecha_hora ?? ''),
    cliente: (a.cliente_nombre as string | null) ?? null,
  }));

  const totalAnulado = Math.round(anulaciones.reduce((s, a) => s + a.monto, 0) * 100) / 100;

  const turnosDescuadrados: TurnoDescuadreResumen[] = (turnosDiffRes.data ?? []).map((t) => ({
    id: String(t.id),
    fecha: String(t.fecha ?? ''),
    turno: (t.turno === 'Mañana' ? 'Mañana' : 'Tarde') as TurnoNombre,
    diferencia: Number(t.diferencia) || 0,
    observaciones: (t.observaciones as string | null) ?? null,
  }));

  return {
    comparativa,
    planes: planesDesglose,
    productos: prodsDesglose,
    categorias: categoriasDesglose,
    porDiaSemana: semanaMap,
    controlCaja: {
      anulaciones,
      totalAnulado,
      turnosDescuadrados,
    },
  };
}
export async function resumenPeriodo(desde: string, hasta: string): Promise<ResumenPeriodoFila[]> {
  const { data, error } = await supabase.rpc('resumen_periodo', {
    p_desde: desde,
    p_hasta: hasta,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as ResumenPeriodoFila[];
}

type VentaLineaResumen = {
  venta_grupo_id: string | null;
  descripcion: string | null;
  cantidad: number | null;
};

/**
 * Reemplaza el genérico "Venta mostrador" en movimientos de tipo VENTA_PRODUCTO
 * por los productos reales vendidos (p. ej. "Agua Cielo ×2, Proteína").
 */
async function enriquecerConceptosVenta(
  movimientos: MovimientoExport[],
  ventasConocidas: VentaLineaResumen[] = []
): Promise<MovimientoExport[]> {
  const idsVenta = movimientos
    .filter((m) => m.categoria === 'VENTA_PRODUCTO')
    .map((m) => m.movimiento_id);
  if (idsVenta.length === 0) return movimientos;

  const { data: linksData, error: linksErr } = await supabase
    .from('movimientos_caja')
    .select('id, venta_grupo_id')
    .in('id', idsVenta);
  if (linksErr || !linksData || linksData.length === 0) return movimientos;

  const grupoPorMov = new Map<string, string>();
  const gruposNecesarios = new Set<string>();
  for (const row of linksData) {
    if (row.id && row.venta_grupo_id) {
      grupoPorMov.set(String(row.id), String(row.venta_grupo_id));
      gruposNecesarios.add(String(row.venta_grupo_id));
    }
  }
  if (gruposNecesarios.size === 0) return movimientos;

  const itemsPorGrupo = new Map<string, string[]>();
  const agregarLinea = (grupoId: string, desc: string, cant: number) => {
    const etiqueta = cant > 1 ? `${desc} ×${cant}` : desc;
    const lista = itemsPorGrupo.get(grupoId) ?? [];
    lista.push(etiqueta);
    itemsPorGrupo.set(grupoId, lista);
  };

  for (const v of ventasConocidas) {
    if (v.venta_grupo_id && v.descripcion && gruposNecesarios.has(v.venta_grupo_id)) {
      agregarLinea(v.venta_grupo_id, String(v.descripcion), Number(v.cantidad) || 1);
    }
  }

  const gruposFaltantes = Array.from(gruposNecesarios).filter((g) => !itemsPorGrupo.has(g));
  if (gruposFaltantes.length > 0) {
    const { data: extraVentas } = await supabase
      .from('ventas_productos')
      .select('venta_grupo_id, descripcion, cantidad')
      .in('venta_grupo_id', gruposFaltantes)
      .limit(500);
    for (const v of extraVentas ?? []) {
      if (v.venta_grupo_id && v.descripcion) {
        agregarLinea(
          String(v.venta_grupo_id),
          String(v.descripcion),
          Number(v.cantidad) || 1
        );
      }
    }
  }

  return movimientos.map((m) => {
    if (m.categoria !== 'VENTA_PRODUCTO') return m;
    const grupoId = grupoPorMov.get(m.movimiento_id);
    if (!grupoId) return m;
    const items = itemsPorGrupo.get(grupoId);
    if (!items || items.length === 0) return m;
    return { ...m, Concepto: items.join(', ') };
  });
}

/** Filas en formato contable para exportar a .xlsx (paginadas, máx. 1000). */
export async function movimientosParaExport(
  gymId: string,
  desde: string,
  hasta: string,
  pagina = 0
): Promise<MovimientoExport[]> {
  const tam = 1000;
  const { data, error } = await supabase
    .from('v_movimientos_export')
    .select('movimiento_id, "Fecha", "Hora", "Turno", "Tipo", "Concepto", "Monto", "Método", "Socio/Cliente", "Responsable", categoria, estado')
    .eq('gym_id', gymId)
    .eq('estado', 'ACTIVO')
    .gte('Fecha', desde)
    .lte('Fecha', hasta)
    .order('Fecha')
    .order('Hora')
    .range(pagina * tam, pagina * tam + tam - 1);
  if (error) throw new Error(error.message);
  const filas = (data ?? []) as unknown as MovimientoExport[];
  return enriquecerConceptosVenta(filas);
}

/** Resumen por cada día de un mes (1..12) para el calendario del panel administrador. */
export async function obtenerResumenMesCalendario(
  gymId: string,
  anio: number,
  mes: number
): Promise<Record<string, ResumenDiaCalendario>> {
  const pad = (n: number) => String(n).padStart(2, '0');
  const primerDia = `${anio}-${pad(mes)}-01`;
  const ultimoDiaNum = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  const ultimoDia = `${anio}-${pad(mes)}-${pad(ultimoDiaNum)}`;

  const [filasCaja, asisRes] = await Promise.all([
    resumenPeriodo(primerDia, ultimoDia),
    supabase
      .from('asistencias')
      .select('fecha')
      .eq('gym_id', gymId)
      .gte('fecha', primerDia)
      .lte('fecha', ultimoDia)
      .limit(5000),
  ]);

  if (asisRes.error) throw new Error(asisRes.error.message);

  const mapa: Record<string, ResumenDiaCalendario> = {};
  const asegurarDia = (fecha: string) => {
    if (!mapa[fecha]) {
      mapa[fecha] = { fecha, ingresos: 0, egresos: 0, operaciones: 0, asistencias: 0 };
    }
    return mapa[fecha];
  };

  for (const r of filasCaja) {
    const d = asegurarDia(r.fecha);
    const monto = Number(r.total) || 0;
    const cant = Number(r.cantidad) || 0;
    if (r.tipo === 'INGRESO') {
      d.ingresos = Math.round((d.ingresos + monto) * 100) / 100;
    } else {
      d.egresos = Math.round((d.egresos + monto) * 100) / 100;
    }
    d.operaciones += cant;
  }

  for (const a of asisRes.data ?? []) {
    const fecha = String(a.fecha ?? '').slice(0, 10);
    if (fecha) asegurarDia(fecha).asistencias += 1;
  }

  return mapa;
}

/** Detalle completo de ventas, movimientos, asistencias y nuevos socios de un día (hora Lima). */
export async function obtenerDetalleDia(
  gymId: string,
  fecha: string
): Promise<DetalleDiaAdmin> {
  const inicioDia = `${fecha}T00:00:00-05:00`;
  const finDia = `${fecha}T23:59:59.999-05:00`;

  const [movRes, ventasRes, asisRes, sociosRes] = await Promise.all([
    supabase
      .from('v_movimientos_export')
      .select(
        'movimiento_id, "Fecha", "Hora", "Turno", "Tipo", "Concepto", "Monto", "Método", "Socio/Cliente", "Responsable", categoria, estado'
      )
      .eq('gym_id', gymId)
      .eq('Fecha', fecha)
      .order('Hora', { ascending: false })
      .limit(500),
    supabase
      .from('ventas_productos')
      .select('venta_grupo_id, descripcion, cantidad, total, estado')
      .eq('gym_id', gymId)
      .gte('created_at', inicioDia)
      .lte('created_at', finDia)
      .limit(500),
    supabase
      .from('asistencias')
      .select('id', { count: 'exact', head: true })
      .eq('gym_id', gymId)
      .eq('fecha', fecha),
    supabase
      .from('socios')
      .select('id', { count: 'exact', head: true })
      .eq('gym_id', gymId)
      .eq('activo', true)
      .gte('created_at', inicioDia)
      .lte('created_at', finDia),
  ]);

  if (movRes.error) throw new Error(movRes.error.message);
  if (ventasRes.error) throw new Error(ventasRes.error.message);
  if (asisRes.error) throw new Error(asisRes.error.message);
  if (sociosRes.error) throw new Error(sociosRes.error.message);

  const ventasDia = (ventasRes.data ?? []) as Array<{
    venta_grupo_id: string | null;
    descripcion: string | null;
    cantidad: number | null;
    total: number | null;
    estado: string | null;
  }>;

  const rawMovimientos = (movRes.data ?? []) as unknown as MovimientoExport[];
  const movimientos = await enriquecerConceptosVenta(rawMovimientos, ventasDia);
  const porMetodo: Record<MetodoPago, number> = {
    Efectivo: 0,
    Yape: 0,
    Plin: 0,
    Tarjeta: 0,
  };

  let ingresos = 0;
  let egresos = 0;
  let operacionesActivas = 0;
  let anulaciones = 0;
  const mapaMembresias = new Map<string, { total: number; cantidad: number }>();

  for (const m of movimientos) {
    if (m.estado !== 'ACTIVO') {
      anulaciones += 1;
      continue;
    }
    operacionesActivas += 1;
    const monto = Number(m.Monto) || 0;
    const esIngreso = m.Tipo.toLowerCase() === 'ingreso';

    if (esIngreso) {
      ingresos += monto;
      const metodo = m['Método'];
      if (metodo in porMetodo) {
        porMetodo[metodo] = Math.round((porMetodo[metodo] + monto) * 100) / 100;
      }
      if (m.categoria === 'MEMBRESIA') {
        const nombreLimpio = m.Concepto.replace(/^Membresía\s+/i, '').trim() || m.Concepto;
        const prev = mapaMembresias.get(nombreLimpio) ?? { total: 0, cantidad: 0 };
        mapaMembresias.set(nombreLimpio, {
          total: Math.round((prev.total + monto) * 100) / 100,
          cantidad: prev.cantidad + 1,
        });
      }
    } else {
      egresos += monto;
    }
  }

  ingresos = Math.round(ingresos * 100) / 100;
  egresos = Math.round(egresos * 100) / 100;

  const membresias: DesglosePlan[] = Array.from(mapaMembresias.entries())
    .map(([nombre, d]) => ({ nombre, total: d.total, cantidad: d.cantidad }))
    .sort((a, b) => b.total - a.total);

  const mapaProductos = new Map<string, { total: number; unidades: number }>();
  for (const v of ventasDia) {
    if (v.estado !== 'ACTIVO') continue;
    const nombre = String(v.descripcion ?? '');
    if (!nombre) continue;
    const prev = mapaProductos.get(nombre) ?? { total: 0, unidades: 0 };
    mapaProductos.set(nombre, {
      total: Math.round((prev.total + (Number(v.total) || 0)) * 100) / 100,
      unidades: prev.unidades + (Number(v.cantidad) || 0),
    });
  }
  const productos: DesgloseProducto[] = Array.from(mapaProductos.entries())
    .map(([nombre, d]) => ({ nombre, total: d.total, unidades: d.unidades }))
    .sort((a, b) => b.total - a.total);

  return {
    fecha,
    ingresos,
    egresos,
    neto: Math.round((ingresos - egresos) * 100) / 100,
    porMetodo,
    operacionesActivas,
    anulaciones,
    asistencias: asisRes.count ?? 0,
    nuevosSocios: sociosRes.count ?? 0,
    membresias,
    productos,
    movimientos,
  };
}
