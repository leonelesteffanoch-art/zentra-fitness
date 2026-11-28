/** Fecha de hoy (YYYY-MM-DD) en la zona horaria del negocio. */
export function hoyLima(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
}

/** Suma días a una fecha YYYY-MM-DD de forma segura sin desfase horario. */
export function sumarDias(fecha: string, dias: number): string {
  const [y, m, d] = fecha.split('-').map(Number);
  if (!y || !m || !d) return fecha;
  const dt = new Date(Date.UTC(y, m - 1, d + dias));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Calcula la fecha de vencimiento de un plan.
 * Para planes mensuales (múltiplos de 30 días o 365 días = 12 meses), conserva el día del mes
 * calendario (ej: 07/08 + 2 meses = 07/10; 31/01 + 1 mes = 28/02).
 */
export function calcularFechaFinPlan(fechaInicio: string, duracionDias: number): string {
  const meses =
    duracionDias === 365
      ? 12
      : duracionDias >= 30 && duracionDias % 30 === 0
      ? duracionDias / 30
      : 0;
  if (meses === 0) return sumarDias(fechaInicio, duracionDias);

  const [y, m, d] = fechaInicio.split('-').map(Number);
  if (!y || !m || !d) return fechaInicio;

  const totalMeses = (m - 1) + meses;
  const anioDest = y + Math.floor(totalMeses / 12);
  const mesDest = totalMeses % 12; // 0..11
  const ultimoDiaMes = new Date(Date.UTC(anioDest, mesDest + 1, 0)).getUTCDate();
  const diaDest = Math.min(d, ultimoDiaMes);

  const mm = String(mesDest + 1).padStart(2, '0');
  const dd = String(diaDest).padStart(2, '0');
  return `${anioDest}-${mm}-${dd}`;
}

/** Diferencia en días exactos (fechaFin - fechaBase) usando fechas YYYY-MM-DD. */
export function diffDiasISO(fechaFin: string, fechaBase: string = hoyLima()): number {
  const [ya, ma, da] = fechaFin.split('-').map(Number);
  const [yb, mb, db] = fechaBase.split('-').map(Number);
  if (!ya || !ma || !da || !yb || !mb || !db) return 0;
  return Math.round((Date.UTC(ya, ma - 1, da) - Date.UTC(yb, mb - 1, db)) / 86_400_000);
}

/** Convierte YYYY-MM-DD (o timestamp ISO) a DD/MM/YYYY para lectura rápida. */
export function formatearFechaDMY(fecha?: string | null): string {
  if (!fecha) return '—';
  const iso = fecha.slice(0, 10);
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return fecha;
  return `${d}/${m}/${y}`;
}

export const soles = (n: number) =>
  `S/ ${n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Detecta DNI provisional (99...) o nombre/apellido marcado como "(Pendiente)" tras migración. */
export function estadoDatosSocio(s: {
  dni: string;
  nombres: string;
  apellidos: string;
  telefono?: string | null;
}) {
  const dniProvisional = /^99\d{7,}$/.test(s.dni.trim());
  const nombrePendiente =
    s.nombres.includes('(Pendiente)') || s.apellidos.includes('(Pendiente)');
  const sinTelefono = !s.telefono?.trim();
  return {
    dniProvisional,
    nombrePendiente,
    sinTelefono,
    incompleto: dniProvisional || nombrePendiente,
  };
}

/** Capitaliza la primera letra de cada palabra (preservando "(Pendiente)"). */
export function capitalizarNombre(texto: string): string {
  const limpio = texto.replace(/\s+/g, ' ').trim();
  if (!limpio) return '';
  if (limpio.toLowerCase() === '(pendiente)') return '(Pendiente)';
  return limpio
    .split(' ')
    .map((p) => {
      if (p.toLowerCase() === '(pendiente)') return '(Pendiente)';
      return p.charAt(0).toLocaleUpperCase('es-PE') + p.slice(1).toLocaleLowerCase('es-PE');
    })
    .join(' ');
}

/** Formatea apellidos y nombres con iniciales en mayúscula y sin coma. */
export function formatearNombreSocio(s: {
  nombres?: string | null;
  apellidos?: string | null;
}): string {
  const ape = capitalizarNombre(s.apellidos ?? '');
  const nom = capitalizarNombre(s.nombres ?? '');
  return [ape, nom].filter(Boolean).join(' ');
}
