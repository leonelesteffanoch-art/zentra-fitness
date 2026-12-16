import { supabase } from '@/lib/supabase';
import { hoyLima, sumarDias } from '@/lib/formato';
import type {
  Socio,
  SocioEstado,
  Plan,
  MembresiaEstado,
  PagoInput,
} from '@/types';

const LIMITE_LISTADO = 20;

const COLUMNAS_ESTADO =
  'socio_id, gym_id, dni, nombres, apellidos, foto_url, telefono, membresia_id, plan, fecha_inicio, fecha_fin, dias_restantes, saldo_pendiente, semaforo';

/** Quita caracteres que rompen el filtro .or() de PostgREST y los comodines LIKE. */
function sanitizar(term: string): string {
  return term.replace(/[%_,()*\\]/g, ' ').trim();
}

export type FiltroEstadoSocio = 'todos' | 'activos' | 'por_vencer' | 'vencidos' | 'morosos';

/**
 * Busca socios por DNI (solo dígitos) o por nombre/apellido.
 * 1 sola consulta, máximo 20 filas. Devuelve el estado con semáforo.
 */
export async function buscarSocios(
  gymId: string,
  termino: string,
  filtro: FiltroEstadoSocio = 'todos'
): Promise<SocioEstado[]> {
  const t = sanitizar(termino);
  if (t.length < 2) return [];

  let query = supabase
    .from('v_socio_estado')
    .select(COLUMNAS_ESTADO)
    .eq('gym_id', gymId)
    .limit(LIMITE_LISTADO);

  if (filtro === 'activos') query = query.eq('semaforo', 'VERDE');
  else if (filtro === 'por_vencer') query = query.gte('dias_restantes', 0).lte('dias_restantes', 3);
  else if (filtro === 'vencidos') query = query.eq('semaforo', 'ROJO');
  else if (filtro === 'morosos') query = query.gt('saldo_pendiente', 0);

  if (/^\d+$/.test(t)) {
    query = query.like('dni', `${t}%`);
  } else {
    const palabras = t
      .replace(/[,()]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    for (const palabra of palabras) {
      query = query.or(`nombres.ilike.%${palabra}%,apellidos.ilike.%${palabra}%`);
    }
  }

  const { data, error } = await query.order('apellidos');
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as SocioEstado[];
}

/** Listado paginado de socios con su estado y semáforo actual. */
export async function listarSociosEstado(
  gymId: string,
  pagina = 0,
  filtro: FiltroEstadoSocio = 'todos'
): Promise<SocioEstado[]> {
  const desde = pagina * LIMITE_LISTADO;
  let query = supabase
    .from('v_socio_estado')
    .select(COLUMNAS_ESTADO)
    .eq('gym_id', gymId);

  if (filtro === 'activos') query = query.eq('semaforo', 'VERDE');
  else if (filtro === 'por_vencer') query = query.gte('dias_restantes', 0).lte('dias_restantes', 3);
  else if (filtro === 'vencidos') query = query.eq('semaforo', 'ROJO');
  else if (filtro === 'morosos') query = query.gt('saldo_pendiente', 0);

  const { data, error } = await query
    .order('apellidos')
    .range(desde, desde + LIMITE_LISTADO - 1);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as SocioEstado[];
}

/** Obtiene el estado actual de un socio específico por su ID. */
export async function obtenerSocioEstadoPorId(socioId: string): Promise<SocioEstado | null> {
  const { data, error } = await supabase
    .from('v_socio_estado')
    .select(COLUMNAS_ESTADO)
    .eq('socio_id', socioId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as SocioEstado) ?? null;
}

export interface ResumenPadronSocios {
  total: number;
  activos: number;
  porVencer: number;
  vencidos: number;
  morosos: number;
  deudaTotal: number;
}

export interface SocioAccionable {
  socio_id: string;
  dni: string;
  nombres: string;
  apellidos: string;
  telefono: string | null;
  plan: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  dias_restantes: number | null;
  saldo_pendiente: number;
  diasSinVenir?: number;
  valorPlan?: number;
}

export interface AccionablesPadron {
  conDeuda: SocioAccionable[];
  totalDeudores: number;
  montoDeudaTotal: number;
  porRenovar: SocioAccionable[];
  totalPorRenovar: number;
  valorRenovacionEstimado: number;
  inactivos: SocioAccionable[];
  totalInactivos: number;
}

/** Calcula las 3 listas accionables clave para el dueño: deudores, renovaciones urgentes e inactivos 7+ días. */
export async function obtenerAccionablesPadron(
  gymId: string,
  planesCatalogo: Plan[] = []
): Promise<AccionablesPadron> {
  const hoy = hoyLima();
  const hace30 = sumarDias(hoy, -30);

  const [estRes, asisRes] = await Promise.all([
    supabase
      .from('v_socio_estado')
      .select(
        'socio_id, dni, nombres, apellidos, telefono, plan, fecha_inicio, fecha_fin, dias_restantes, saldo_pendiente, semaforo'
      )
      .eq('gym_id', gymId),
    supabase
      .from('asistencias')
      .select('socio_id, fecha')
      .eq('gym_id', gymId)
      .gte('fecha', hace30)
      .order('fecha', { ascending: false })
      .limit(3000),
  ]);

  if (estRes.error) throw new Error(estRes.error.message);

  const precioPorPlan = new Map<string, number>();
  for (const p of planesCatalogo) {
    precioPorPlan.set(p.nombre.trim().toLowerCase(), Number(p.precio) || 0);
  }

  const ultimaAsistenciaPorSocio = new Map<string, string>();
  for (const a of asisRes.data ?? []) {
    const sid = String(a.socio_id ?? '');
    const fecha = String(a.fecha ?? '').slice(0, 10);
    if (sid && fecha && !ultimaAsistenciaPorSocio.has(sid)) {
      ultimaAsistenciaPorSocio.set(sid, fecha);
    }
  }

  const filas = (estRes.data ?? []) as Array<SocioAccionable & { semaforo: 'VERDE' | 'AMBAR' | 'ROJO' }>;

  const deudoresTodos: SocioAccionable[] = [];
  let montoDeudaTotal = 0;

  const porRenovarTodos: SocioAccionable[] = [];
  let valorRenovacionEstimado = 0;

  const inactivosTodos: SocioAccionable[] = [];
  const hoyMs = new Date(`${hoy}T00:00:00Z`).getTime();

  for (const s of filas) {
    const saldo = Number(s.saldo_pendiente) || 0;
    const valorPlan = s.plan ? precioPorPlan.get(s.plan.trim().toLowerCase()) ?? 80 : 80;

    if (saldo > 0) {
      montoDeudaTotal += saldo;
      deudoresTodos.push({ ...s, saldo_pendiente: saldo });
    }

    if (s.dias_restantes !== null && s.dias_restantes >= -7 && s.dias_restantes <= 3) {
      valorRenovacionEstimado += valorPlan;
      porRenovarTodos.push({ ...s, saldo_pendiente: saldo, valorPlan });
    }

    if (s.semaforo !== 'ROJO' && s.dias_restantes !== null && s.dias_restantes >= 4) {
      const refFecha = ultimaAsistenciaPorSocio.get(s.socio_id) ?? s.fecha_inicio;
      if (refFecha) {
        const refMs = new Date(`${refFecha.slice(0, 10)}T00:00:00Z`).getTime();
        const diasSinVenir = Math.max(0, Math.floor((hoyMs - refMs) / (1000 * 60 * 60 * 24)));
        if (diasSinVenir >= 7) {
          inactivosTodos.push({ ...s, saldo_pendiente: saldo, diasSinVenir });
        }
      }
    }
  }

  deudoresTodos.sort((a, b) => b.saldo_pendiente - a.saldo_pendiente);
  porRenovarTodos.sort((a, b) => (a.dias_restantes ?? 0) - (b.dias_restantes ?? 0));
  inactivosTodos.sort((a, b) => (b.diasSinVenir ?? 0) - (a.diasSinVenir ?? 0));

  return {
    conDeuda: deudoresTodos.slice(0, 50),
    totalDeudores: deudoresTodos.length,
    montoDeudaTotal: Math.round(montoDeudaTotal * 100) / 100,
    porRenovar: porRenovarTodos.slice(0, 50),
    totalPorRenovar: porRenovarTodos.length,
    valorRenovacionEstimado: Math.round(valorRenovacionEstimado * 100) / 100,
    inactivos: inactivosTodos.slice(0, 50),
    totalInactivos: inactivosTodos.length,
  };
}
export async function obtenerResumenPadron(gymId: string): Promise<ResumenPadronSocios> {
  const { data, error } = await supabase
    .from('v_socio_estado')
    .select('semaforo, dias_restantes, saldo_pendiente')
    .eq('gym_id', gymId);
  if (error) throw new Error(error.message);

  const filas = (data ?? []) as Array<{
    semaforo: 'VERDE' | 'AMBAR' | 'ROJO';
    dias_restantes: number | null;
    saldo_pendiente: number;
  }>;

  let activos = 0;
  let porVencer = 0;
  let vencidos = 0;
  let morosos = 0;
  let deudaTotal = 0;

  for (const f of filas) {
    if (f.semaforo === 'VERDE') activos += 1;
    else if (f.semaforo === 'ROJO') vencidos += 1;

    if (f.dias_restantes !== null && f.dias_restantes >= 0 && f.dias_restantes <= 3) {
      porVencer += 1;
    }
    const saldo = Number(f.saldo_pendiente ?? 0);
    if (saldo > 0) {
      morosos += 1;
      deudaTotal += saldo;
    }
  }

  return {
    total: filas.length,
    activos,
    porVencer,
    vencidos,
    morosos,
    deudaTotal: Number(deudaTotal.toFixed(2)),
  };
}

/** Listado paginado de socios (admin / pantalla Socios). */
export async function listarSocios(gymId: string, pagina = 0): Promise<Socio[]> {
  const desde = pagina * LIMITE_LISTADO;
  const { data, error } = await supabase
    .from('socios')
    .select('id, gym_id, dni, nombres, apellidos, telefono, email, foto_url, activo, created_at')
    .eq('gym_id', gymId)
    .eq('activo', true)
    .order('created_at', { ascending: false })
    .range(desde, desde + LIMITE_LISTADO - 1);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as Socio[];
}

export type NuevoSocio = Pick<Socio, 'dni' | 'nombres' | 'apellidos'> &
  Partial<Pick<Socio, 'telefono' | 'email' | 'fecha_nacimiento' | 'foto_url' | 'observaciones'>>;

export async function crearSocio(gymId: string, createdBy: string, socio: NuevoSocio) {
  const { data, error } = await supabase
    .from('socios')
    .insert({ ...socio, gym_id: gymId, created_by: createdBy })
    .select('id, dni, nombres, apellidos')
    .single();
  if (error) {
    if (error.code === '23505') throw new Error('Ya existe un socio con ese DNI');
    throw new Error(error.message);
  }
  return data;
}

export async function actualizarSocio(
  socioId: string,
  cambios: Partial<Omit<Socio, 'id' | 'gym_id' | 'created_at' | 'created_by'>>
) {
  const { error } = await supabase.from('socios').update(cambios).eq('id', socioId);
  if (error) {
    if (error.code === '23505') throw new Error('Ya existe otro socio registrado con ese DNI');
    throw new Error(error.message);
  }
}

export interface ResumenBajaSocio {
  tieneHistorial: boolean;
  membresias: number;
  asistencias: number;
  ventas: number;
  movimientos: number;
}

/** Consulta si el socio tiene registros vinculados para anticipar si se eliminará o archivará. */
export async function resumenHistorialParaBaja(socioId: string): Promise<ResumenBajaSocio> {
  const [mRes, aRes, vRes, mcRes] = await Promise.all([
    supabase.from('membresias').select('id', { count: 'exact', head: true }).eq('socio_id', socioId),
    supabase.from('asistencias').select('id', { count: 'exact', head: true }).eq('socio_id', socioId),
    supabase.from('ventas_productos').select('id', { count: 'exact', head: true }).eq('socio_id', socioId),
    supabase.from('movimientos_caja').select('id', { count: 'exact', head: true }).eq('socio_id', socioId),
  ]);
  for (const r of [mRes, aRes, vRes, mcRes]) {
    if (r.error) throw new Error(r.error.message);
  }
  const membresias = mRes.count ?? 0;
  const asistencias = aRes.count ?? 0;
  const ventas = vRes.count ?? 0;
  const movimientos = mcRes.count ?? 0;
  return {
    tieneHistorial: membresias + asistencias + ventas + movimientos > 0,
    membresias,
    asistencias,
    ventas,
    movimientos,
  };
}

/**
 * Da de baja a un socio de forma híbrida:
 * - Si no tiene historial en membresías, asistencias, ventas o caja: elimina la fila por completo.
 * - Si ya tiene historial: archiva (activo = false) y libera su DNI para que pueda re-inscribirse en el futuro.
 */
export async function darDeBajaSocio(
  socioId: string,
  dniActual: string
): Promise<{ eliminado: boolean; archivado: boolean }> {
  const { error: delErr } = await supabase.from('socios').delete().eq('id', socioId);
  if (!delErr) {
    return { eliminado: true, archivado: false };
  }
  if (delErr.code && delErr.code !== '23503') {
    throw new Error(delErr.message);
  }

  const { data: actual, error: readErr } = await supabase
    .from('socios')
    .select('dni, observaciones')
    .eq('id', socioId)
    .maybeSingle();

  if (readErr || !actual) {
    throw new Error(readErr?.message ?? 'No se encontró el socio para dar de baja');
  }

  const dniOriginal = String(actual.dni ?? dniActual);
  const dniArchivado = dniOriginal.includes('__BAJA_')
    ? dniOriginal
    : `${dniOriginal}__BAJA_${socioId.slice(0, 8)}`;
  const notaBaja = `[Baja · DNI: ${dniOriginal}]`;
  const obsActual = (actual.observaciones as string | null)?.trim();
  const nuevasObs = obsActual
    ? obsActual.includes(notaBaja)
      ? obsActual
      : `${obsActual}\n${notaBaja}`
    : notaBaja;

  const { error: updErr } = await supabase
    .from('socios')
    .update({
      activo: false,
      dni: dniArchivado,
      observaciones: nuevasObs,
    })
    .eq('id', socioId);

  if (updErr) throw new Error(updErr.message);
  return { eliminado: false, archivado: true };
}

// ---------- Planes y membresías ----------

export async function listarPlanes(gymId: string, incluirInactivos = false): Promise<Plan[]> {
  let query = supabase
    .from('planes')
    .select('id, gym_id, nombre, descripcion, duracion_dias, precio, permite_congelar, max_dias_congelar, visible_landing, activo')
    .eq('gym_id', gymId)
    .order('duracion_dias')
    .limit(LIMITE_LISTADO);
  if (!incluirInactivos) query = query.eq('activo', true);
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as Plan[];
}

export type DatosPlan = Pick<
  Plan,
  'nombre' | 'duracion_dias' | 'precio' | 'permite_congelar' | 'visible_landing' | 'activo'
> &
  Partial<Pick<Plan, 'descripcion' | 'max_dias_congelar'>>;

export async function crearPlan(gymId: string, plan: DatosPlan) {
  const { error } = await supabase.from('planes').insert({ ...plan, gym_id: gymId });
  if (error) throw new Error(error.message);
}

export async function actualizarPlan(planId: string, cambios: Partial<DatosPlan>) {
  const { error } = await supabase.from('planes').update(cambios).eq('id', planId);
  if (error) throw new Error(error.message);
}

/** Elimina un plan. Si tiene membresías históricas asociadas, se archiva (activo = false) para no romper integridad. */
export async function eliminarPlan(
  planId: string
): Promise<{ eliminado: boolean; archivado: boolean }> {
  const { error } = await supabase.from('planes').delete().eq('id', planId);
  if (!error) {
    return { eliminado: true, archivado: false };
  }
  const { error: updErr } = await supabase
    .from('planes')
    .update({ activo: false, visible_landing: false })
    .eq('id', planId);
  if (updErr) throw new Error(updErr.message);
  return { eliminado: false, archivado: true };
}

/** Historial de membresías de un socio (con pagado y saldo). */
export async function membresiasDeSocio(socioId: string): Promise<MembresiaEstado[]> {
  const { data, error } = await supabase
    .from('v_membresias_estado')
    .select('membresia_id, gym_id, socio_id, plan_id, plan, fecha_inicio, fecha_fin, dias_congelados, precio_total, estado, monto_pagado, saldo_pendiente, dias_restantes')
    .eq('socio_id', socioId)
    .order('fecha_fin', { ascending: false })
    .limit(LIMITE_LISTADO);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as MembresiaEstado[];
}

/** Obtiene una membresía específica desde la vista de estado. */
export async function obtenerMembresiaEstadoPorId(
  membresiaId: string
): Promise<MembresiaEstado | null> {
  const { data, error } = await supabase
    .from('v_membresias_estado')
    .select('membresia_id, gym_id, socio_id, plan_id, plan, fecha_inicio, fecha_fin, dias_congelados, precio_total, estado, monto_pagado, saldo_pendiente, dias_restantes')
    .eq('membresia_id', membresiaId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as unknown as MembresiaEstado) ?? null;
}

/** Corrige plan, fechas y/o saldo pendiente de una membresía sin alterar movimientos de caja. */
export async function editarMembresia(payload: {
  membresiaId: string;
  planId: string;
  fechaInicio: string;
  fechaFin: string;
  saldoPendiente: number;
}): Promise<void> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) throw new Error('Sesión expirada. Vuelve a iniciar sesión.');

  const res = await fetch('/api/socios/membresia', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as { error?: string };
  if (!res.ok) throw new Error(data.error ?? 'No se pudo actualizar la membresía');
}

/** Vende o renueva una membresía. Pagos parciales o mixtos; [] = todo a deuda. */
export async function registrarMembresia(
  socioId: string,
  planId: string,
  fechaInicio: string,
  pagos: PagoInput[] = [],
  fechaFinEsperada?: string
): Promise<string> {
  const { data, error } = await supabase.rpc('registrar_membresia', {
    p_socio_id: socioId,
    p_plan_id: planId,
    p_fecha_inicio: fechaInicio,
    p_pagos: pagos,
  });
  if (error) throw new Error(error.message);
  const membresiaId = data as string;

  if (fechaFinEsperada) {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (token) {
      const res = await fetch('/api/socios/membresia', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          membresiaId,
          fechaFin: fechaFinEsperada,
          soloFechaFin: true,
        }),
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error ?? 'Se registró el cobro, pero no se pudo fijar la fecha de vencimiento');
      }
    }
  }

  return membresiaId;
}

/** Abona a la deuda de una membresía (pago a cuenta). */
export async function abonarMembresia(membresiaId: string, pagos: PagoInput[]) {
  const { error } = await supabase.rpc('abonar_membresia', {
    p_membresia_id: membresiaId,
    p_pagos: pagos,
  });
  if (error) throw new Error(error.message);
}

/** Congela días: se suman a fecha_fin. Devuelve la nueva fecha_fin. */
export async function congelarMembresia(membresiaId: string, dias: number): Promise<string> {
  const { data, error } = await supabase.rpc('congelar_membresia', {
    p_membresia_id: membresiaId,
    p_dias: dias,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function anularMembresia(membresiaId: string, motivo: string) {
  const { error } = await supabase.rpc('anular_membresia', {
    p_id: membresiaId,
    p_motivo: motivo,
  });
  if (error) throw new Error(error.message);
}
