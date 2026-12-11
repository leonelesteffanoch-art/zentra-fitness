'use client';

import { useEffect, useMemo, useState } from 'react';
import { History, Loader2, Plus, X } from 'lucide-react';
import { Portal } from '@/components/Portal';
import { listarPlanes, registrarMembresia, abonarMembresia } from '@/services/sociosService';
import { asegurarTurnoAbierto } from '@/services/cajaService';
import { supabase } from '@/lib/supabase';
import {
  calcularFechaFinPlan,
  diffDiasISO,
  formatearFechaDMY,
  formatearNombreSocio,
  hoyLima,
  soles,
} from '@/lib/formato';
import type { MetodoPago, PagoInput, Plan, SocioEstado } from '@/types';

export type ModoCobro = 'renovar' | 'abonar';

interface Props {
  modo: ModoCobro;
  socio: SocioEstado;
  gymId: string;
  hayTurno: boolean;
  onClose: () => void;
  onDone: (mensaje: string) => void;
}

interface LineaPago {
  metodo: MetodoPago;
  monto: string;
}

const METODOS: MetodoPago[] = ['Efectivo', 'Yape', 'Plin', 'Tarjeta'];

function anioFechaValido(fechaISO: string): boolean {
  const y = Number(fechaISO.slice(0, 4));
  return /^\d{4}-\d{2}-\d{2}$/.test(fechaISO) && y >= 2020 && y <= 2035;
}

function inicioSugerido(socio: SocioEstado): string {
  if (socio.fecha_fin && socio.dias_restantes !== null && socio.dias_restantes >= 0) {
    return socio.fecha_fin;
  }
  return hoyLima();
}

export function QuickPaymentModal({ modo, socio, gymId, hayTurno, onClose, onDone }: Props) {
  const [planes, setPlanes] = useState<Plan[]>([]);
  const [planId, setPlanId] = useState<string | null>(null);
  const [fechaInicio, setFechaInicio] = useState(inicioSugerido(socio));

  // Modo migración / ya pagado en sistema anterior
  const [esMigracion, setEsMigracion] = useState(false);
  const [autoMigracion, setAutoMigracion] = useState(false);
  const [fechaFinCustom, setFechaFinCustom] = useState('');
  const [saldoMigracion, setSaldoMigracion] = useState('0');

  const [lineas, setLineas] = useState<LineaPago[]>([{ metodo: 'Efectivo', monto: '' }]);
  const [cargando, setCargando] = useState(modo === 'renovar');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const esSocioNuevo = !socio.membresia_id;

  useEffect(() => {
    if (modo !== 'renovar') return;
    listarPlanes(gymId)
      .then(setPlanes)
      .catch((e: Error) => setError(e.message))
      .finally(() => setCargando(false));
  }, [modo, gymId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const plan = planes.find((p) => p.id === planId) ?? null;
  const fechaFinCalculada = plan ? calcularFechaFinPlan(fechaInicio, plan.duracion_dias) : '';
  const fechaFinEfectiva = esMigracion && fechaFinCustom ? fechaFinCustom : fechaFinCalculada;
  const diasVigenciaHoy = fechaFinEfectiva ? diffDiasISO(fechaFinEfectiva) : null;

  const total = modo === 'renovar' ? (plan?.precio ?? 0) : socio.saldo_pendiente;
  const pagado = useMemo(
    () => lineas.reduce((s, l) => s + (Number(l.monto) || 0), 0),
    [lineas]
  );
  const pendiente = Math.round((total - pagado) * 100) / 100;

  const motivoBloqueo = (() => {
    if (modo === 'renovar' && !plan) return 'Elige un plan';

    if (modo === 'renovar' && (!fechaInicio || !anioFechaValido(fechaInicio))) {
      return 'Revisa el año de la fecha de inicio';
    }

    if (modo === 'renovar' && esMigracion) {
      if (!fechaFinEfectiva || !anioFechaValido(fechaFinEfectiva)) {
        return 'Revisa el año de la fecha de vencimiento';
      }
      if (fechaFinEfectiva < fechaInicio) {
        return 'La fecha de vencimiento no puede ser anterior a la de inicio';
      }
      if ((Number(saldoMigracion) || 0) < 0) return 'El saldo pendiente no puede ser negativo';
      return null;
    }

    if (pagado > total) return 'El pago supera el total';
    if (modo === 'abonar' && pagado <= 0) return 'Ingresa el monto a abonar';
    return null;
  })();

  function pagarTodoCon(metodo: MetodoPago) {
    setLineas([{ metodo, monto: total ? total.toFixed(2) : '' }]);
  }

  function actualizar(i: number, cambio: Partial<LineaPago>) {
    setLineas((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...cambio } : l)));
  }

  async function confirmar() {
    setError(null);
    setEnviando(true);

    try {
      if (modo === 'renovar' && plan && esMigracion) {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) throw new Error('Sesión expirada. Vuelve a iniciar sesión.');

        const saldo = Math.max(0, Math.round((Number(saldoMigracion) || 0) * 100) / 100);
        const res = await fetch('/api/socios/migrar', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            modo: 'individual',
            socioId: socio.socio_id,
            planId: plan.id,
            fechaInicio,
            fechaFin: fechaFinEfectiva,
            saldoPendiente: saldo,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? 'No se pudo migrar la membresía');

        onDone(
          saldo > 0
            ? `Membresía migrada con saldo pendiente ${soles(saldo)}`
            : 'Membresía histórica registrada (sin afectar caja de hoy)'
        );
        return;
      }

      const pagos: PagoInput[] = lineas
        .filter((l) => Number(l.monto) > 0)
        .map((l) => ({ metodo: l.metodo, monto: Number(l.monto) }));

      if (pagado > 0 && !hayTurno) {
        await asegurarTurnoAbierto(gymId);
      }

      if (modo === 'renovar' && plan) {
        await registrarMembresia(socio.socio_id, plan.id, fechaInicio, pagos, fechaFinCalculada);
        onDone(
          pendiente > 0
            ? `Membresía registrada. Queda a cuenta ${soles(pendiente)}`
            : 'Membresía registrada y pagada'
        );
      } else if (socio.membresia_id) {
        await abonarMembresia(socio.membresia_id, pagos);
        onDone(pendiente > 0 ? `Abono registrado. Resta ${soles(pendiente)}` : 'Deuda saldada');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar el cobro');
      setEnviando(false);
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-6">
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cobro-titulo"
          className="modal-animate max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-line bg-surface"
        >
        <header className="flex items-start justify-between border-b border-line/80 p-5">
          <div>
            <p className="text-xs text-muted">
              {formatearNombreSocio(socio)} ·{' '}
              <span className="text-bone">
                {esSocioNuevo ? 'Nuevo socio' : 'Socio registrado'}
              </span>
            </p>
            <h2 id="cobro-titulo" className="section-title mt-0.5 text-xl">
              {modo === 'renovar'
                ? esSocioNuevo
                  ? 'Asignar primer plan'
                  : 'Renovar membresía'
                : 'Cobrar saldo pendiente'}
            </h2>
          </div>
          <button onClick={onClose} className="btn btn-ghost !min-h-9 !px-2" aria-label="Cerrar">
            <X size={18} strokeWidth={1.5} />
          </button>
        </header>

        <div className="space-y-6 p-5">
          {modo === 'renovar' && (
            <>
              <fieldset>
                <legend className="label">Plan</legend>
                {cargando ? (
                  <Loader2 className="animate-spin text-muted" strokeWidth={1.5} />
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {planes.map((p, idx) => {
                      const activo = planId === p.id;
                      const esUltimoImpar = planes.length % 2 === 1 && idx === planes.length - 1;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setPlanId(p.id);
                            const metodoActual = lineas[0]?.metodo ?? 'Efectivo';
                            setLineas([{ metodo: metodoActual, monto: p.precio.toFixed(2) }]);
                            setFechaFinCustom(calcularFechaFinPlan(fechaInicio, p.duracion_dias));
                          }}
                          aria-pressed={activo}
                          className={`rounded-md p-3.5 text-left transition-colors ${
                            esUltimoImpar ? 'sm:col-span-2' : ''
                          } ${
                            activo
                              ? 'bg-surface-2 ring-1 ring-brand'
                              : 'bg-surface-2/60 hover:bg-surface-2'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-semibold leading-snug text-bone">
                              {p.nombre}
                            </span>
                            <span className="shrink-0 whitespace-nowrap text-base font-bold text-bone tabular-nums">
                              {soles(p.precio)}
                            </span>
                          </div>
                          <span className="mt-0.5 block text-xs text-muted">
                            {p.duracion_dias === 1 ? '1 día' : `${p.duracion_dias} días`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </fieldset>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="fecha-inicio" className="label">
                    Fecha de inicio
                  </label>
                  <input
                    id="fecha-inicio"
                    type="date"
                    min="2020-01-01"
                    max="2035-12-31"
                    value={fechaInicio}
                    onChange={(e) => {
                      const nuevaIni = e.target.value;
                      setFechaInicio(nuevaIni);
                      if (plan && nuevaIni && anioFechaValido(nuevaIni)) {
                        setFechaFinCustom(calcularFechaFinPlan(nuevaIni, plan.duracion_dias));
                      }
                      if (nuevaIni && anioFechaValido(nuevaIni)) {
                        const diasAtras = diffDiasISO(hoyLima(), nuevaIni);
                        if (diasAtras > 2) {
                          setEsMigracion(true);
                          setAutoMigracion(true);
                        } else if (autoMigracion) {
                          setEsMigracion(false);
                          setAutoMigracion(false);
                        }
                      }
                    }}
                    className="field font-mono"
                  />
                  {plan && fechaFinEfectiva && (
                    <p className="mt-1.5 text-xs text-muted">
                      Vence el <strong className="text-bone">{formatearFechaDMY(fechaFinEfectiva)}</strong>{' '}
                      {diasVigenciaHoy !== null && (
                        <span
                          className={
                            diasVigenciaHoy < 0
                              ? 'text-bad'
                              : diasVigenciaHoy <= 3
                              ? 'text-warn'
                              : 'text-ok'
                          }
                        >
                          (
                          {diasVigenciaHoy > 0
                            ? `quedan ${diasVigenciaHoy} días`
                            : diasVigenciaHoy === 0
                            ? 'vence hoy'
                            : `venció hace ${Math.abs(diasVigenciaHoy)} días`}
                          )
                        </span>
                      )}
                    </p>
                  )}
                </div>

                {esMigracion && (
                  <div>
                    <label htmlFor="fecha-fin-migracion" className="label">
                      Fecha de vencimiento (editable)
                    </label>
                    <input
                      id="fecha-fin-migracion"
                      type="date"
                      min="2020-01-01"
                      max="2035-12-31"
                      value={fechaFinCustom || fechaFinCalculada}
                      onChange={(e) => setFechaFinCustom(e.target.value)}
                      className="field font-mono"
                    />
                    <p className="mt-1.5 text-[11px] text-muted">
                      Ajusta manualmente si el socio tenía días extra o promoción.
                    </p>
                  </div>
                )}
              </div>

              {/* Opción para migración de socios antiguos */}
              <div className="rounded-md border border-line bg-surface-2/60 p-3.5">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={esMigracion}
                    onChange={(e) => {
                      const activado = e.target.checked;
                      setEsMigracion(activado);
                      setAutoMigracion(false);
                      if (activado && plan) {
                        setFechaFinCustom(calcularFechaFinPlan(fechaInicio, plan.duracion_dias));
                      }
                    }}
                    className="mt-0.5 h-4 w-4 accent-brand"
                  />
                  <div className="text-xs">
                    <span className="flex items-center gap-1.5 font-semibold text-bone">
                      <History size={14} className="text-brand" />
                      Ya pagado anteriormente (Migración / Sistema previo)
                    </span>
                    <span className="mt-0.5 block text-muted">
                      Úsalo para socios que ya compraron meses antes. Mantiene sus fechas y no suma
                      efectivo ficticio a la caja de hoy.
                    </span>
                  </div>
                </label>

                {esMigracion && autoMigracion && (
                  <p className="mt-2.5 rounded border-l-2 border-warn bg-warn/10 px-2.5 py-1.5 text-[11px] text-bone">
                    Activado automáticamente porque la fecha de inicio es de hace más de 2 días
                    (desmárcalo si el cobro sí entró hoy).
                  </p>
                )}

                {esMigracion && (
                  <div className="mt-3 border-t border-line/60 pt-3">
                    <label htmlFor="saldo-migracion" className="label">
                      Saldo pendiente que aún debe (S/) — opcional
                    </label>
                    <input
                      id="saldo-migracion"
                      type="number"
                      min="0"
                      step="0.50"
                      value={saldoMigracion}
                      onChange={(e) => setSaldoMigracion(e.target.value)}
                      className="field !w-44 tabular-nums"
                    />
                    <p className="mt-1 text-[11px] text-muted">
                      Deja <strong>0</strong> si ya canceló todo su plan. Si todavía debe algo,
                      escribe el monto para registrarlo en saldos pendientes.
                    </p>
                  </div>
                )}
              </div>
            </>
          )}

          {(!esMigracion || modo === 'abonar') && (
            <>
              <div className="flex items-baseline justify-between border-y border-line/70 py-3">
                <span className="text-sm text-muted">
                  {modo === 'renovar' ? 'Total del plan' : 'Saldo pendiente'}
                </span>
                <span className="text-2xl font-bold text-bone tabular-nums">{soles(total)}</span>
              </div>

              <fieldset>
                <legend className="label">Pago rápido completo</legend>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {METODOS.map((m) => {
                    const metodoActivo =
                      total > 0 &&
                      lineas.length === 1 &&
                      lineas[0].metodo === m &&
                      Math.round((Number(lineas[0].monto) || 0) * 100) === Math.round(total * 100);
                    return (
                      <button
                        key={m}
                        type="button"
                        disabled={total <= 0}
                        aria-pressed={metodoActivo}
                        onClick={() => pagarTodoCon(m)}
                        className={`btn btn-secondary !min-h-9 ${
                          metodoActivo ? '!border-brand !bg-brand/15 !text-brand' : ''
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
                {modo === 'renovar' && (
                  <button
                    type="button"
                    disabled={total <= 0}
                    onClick={() =>
                      setLineas([{ metodo: lineas[0]?.metodo ?? 'Efectivo', monto: '0' }])
                    }
                    className={`btn btn-secondary mt-2 w-full !min-h-9 text-xs ${
                      total > 0 && pagado === 0
                        ? '!border-warn !bg-warn/15 !text-warn'
                        : 'text-muted hover:text-bone'
                    }`}
                  >
                    Dejar todo a cuenta (S/ 0 hoy)
                  </button>
                )}
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="label">
                  Detalle del cobro (pago completo, adelanto con saldo pendiente o pago dividido)
                </legend>
                {lineas.map((l, i) => (
                  <div key={i} className="flex gap-2">
                    <select
                      aria-label={`Método de pago ${i + 1}`}
                      value={l.metodo}
                      onChange={(e) => actualizar(i, { metodo: e.target.value as MetodoPago })}
                      className="field !w-36"
                    >
                      {METODOS.map((m) => (
                        <option key={m}>{m}</option>
                      ))}
                    </select>
                    <input
                      aria-label={`Monto ${i + 1}`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.50"
                      placeholder="0.00"
                      value={l.monto}
                      onChange={(e) => actualizar(i, { monto: e.target.value })}
                      className="field tabular-nums"
                    />
                    {lineas.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLineas((ls) => ls.filter((_, idx) => idx !== i))}
                        className="btn btn-ghost !px-3"
                        aria-label="Quitar método"
                      >
                        <X size={16} strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                ))}
                {lineas.length < METODOS.length && (
                  <button
                    type="button"
                    onClick={() => {
                      const usados = lineas.map((l) => l.metodo);
                      const libre = METODOS.find((m) => !usados.includes(m)) ?? 'Yape';
                      setLineas((ls) => [
                        ...ls,
                        { metodo: libre, monto: pendiente > 0 ? pendiente.toFixed(2) : '' },
                      ]);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-bone hover:underline"
                  >
                    <Plus size={14} strokeWidth={1.5} /> Agregar otro método
                  </button>
                )}
              </fieldset>

              <dl className="flex items-center justify-between rounded-md bg-surface-2 px-4 py-3 text-sm">
                <div>
                  <dt className="text-xs text-muted">Recibido</dt>
                  <dd className="text-lg font-semibold text-bone tabular-nums">{soles(pagado)}</dd>
                </div>
                <div className="text-right">
                  <dt className="text-xs text-muted">Queda a cuenta</dt>
                  <dd
                    className={`text-lg font-semibold tabular-nums ${
                      pendiente > 0 ? 'text-warn' : 'text-bone'
                    }`}
                  >
                    {soles(Math.max(pendiente, 0))}
                  </dd>
                </div>
              </dl>
            </>
          )}

          {(error ||
            (motivoBloqueo &&
              (Boolean(plan) &&
                (!anioFechaValido(fechaInicio) || esMigracion || pagado > total)))) && (
            <p
              role="alert"
              className="rounded-md border-l-2 border-bad bg-bad/10 px-3 py-2 text-xs text-bad"
            >
              {error ?? motivoBloqueo}
            </p>
          )}
        </div>

        <footer className="flex flex-col gap-2 border-t border-line/80 p-5 sm:flex-row sm:justify-end">
          <button onClick={onClose} className="btn btn-ghost">
            Cancelar
          </button>
          <button
            onClick={confirmar}
            disabled={enviando || motivoBloqueo !== null}
            title={motivoBloqueo ?? undefined}
            className="btn btn-primary !px-6"
          >
            {enviando && <Loader2 size={16} strokeWidth={1.5} className="animate-spin" />}
            {esMigracion && modo === 'renovar'
              ? 'Guardar membresía histórica'
              : modo === 'renovar' && pagado === 0
              ? 'Registrar a cuenta'
              : 'Confirmar cobro'}
          </button>
        </footer>
        </div>
      </div>
    </Portal>
  );
}
