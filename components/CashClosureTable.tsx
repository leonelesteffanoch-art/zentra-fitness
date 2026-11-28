'use client';

import { useMemo, useState } from 'react';
import { ArrowDownCircle, Ban, Check, Filter, Lock, Search, Wallet, X } from 'lucide-react';
import { formatearFechaDMY, soles } from '@/lib/formato';
import type { MovimientoCaja, ResumenTurno, TurnoCaja } from '@/types';

interface SummaryProps {
  turno: TurnoCaja;
  resumen: ResumenTurno;
  cantidadCobros?: number;
  onRegistrarGasto?: () => void;
  onCerrarDia?: () => void;
}

interface TableProps {
  movimientos: MovimientoCaja[];
  onAnular: (id: string, motivo: string) => Promise<void>;
}

function horaLima(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-PE', {
    timeZone: 'America/Lima',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Resumen de hoy a ancho completo: 4 tarjetas KPI claras + barra de medios de pago.
 */
export function CashSummaryStrip({
  turno,
  resumen,
  cantidadCobros,
  onRegistrarGasto,
  onCerrarDia,
}: SummaryProps) {
  const totalIng = Math.max(0, resumen.total_ingresos);
  const yapePlin = Math.round((resumen.ingresos_yape + resumen.ingresos_plin) * 100) / 100;
  const pctEfec = totalIng > 0 ? Math.round((resumen.ingresos_efectivo / totalIng) * 100) : 0;
  const pctYapePlin = totalIng > 0 ? Math.round((yapePlin / totalIng) * 100) : 0;
  const pctTarj = totalIng > 0 ? Math.max(0, 100 - pctEfec - pctYapePlin) : 0;

  return (
    <section aria-label="Resumen de hoy" className="panel-card space-y-5 p-5">
      {/* Cabecera con acciones */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand/15 text-brand ring-1 ring-brand/30">
            <Wallet size={17} strokeWidth={1.85} />
          </div>
          <div>
            <h2 className="section-title text-lg leading-tight">
              Resumen de hoy · Turno {turno.turno}
            </h2>
            <p className="text-xs text-muted">{formatearFechaDMY(turno.fecha)}</p>
          </div>
        </div>

        {(onRegistrarGasto || onCerrarDia) && (
          <div className="flex flex-wrap items-center gap-2">
            {onRegistrarGasto && (
              <button
                type="button"
                onClick={onRegistrarGasto}
                className="btn btn-secondary !min-h-9 !px-3.5 text-xs"
              >
                <ArrowDownCircle size={15} strokeWidth={1.75} />
                Registrar gasto / retiro
              </button>
            )}
            {onCerrarDia && (
              <button
                type="button"
                onClick={onCerrarDia}
                className="btn btn-ghost !min-h-9 !px-3.5 text-xs"
              >
                <Lock size={15} strokeWidth={1.75} />
                Cerrar día
              </button>
            )}
          </div>
        )}
      </div>

      {/* 4 tarjetas KPI horizontales */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {/* 1. Plata en cajón */}
        <div className="rounded-lg border border-brand/40 bg-gradient-to-br from-brand/10 via-surface-2 to-ink p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Plata en cajón (Efectivo)
            </p>
            <span className="rounded bg-brand/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand">
              EN VIVO
            </span>
          </div>
          <p className="mt-1.5 font-mono text-2xl font-bold text-brand tabular-nums sm:text-3xl">
            {soles(resumen.efectivo_esperado)}
          </p>
          <p className="mt-2 border-t border-line/60 pt-2 font-mono text-[11px] text-muted tabular-nums">
            Inicial {soles(resumen.fondo_inicial)} · +{soles(resumen.ingresos_efectivo)} · −
            {soles(resumen.egresos_efectivo)}
          </p>
        </div>

        {/* 2. Yape / Plin */}
        <div className="rounded-lg border border-line/70 bg-ink/50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Yape / Plin
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-purple-400 tabular-nums">
            {soles(yapePlin)}
          </p>
          <p className="mt-2 border-t border-line/60 pt-2 text-[11px] text-muted tabular-nums">
            {resumen.ingresos_tarjeta > 0
              ? `Tarjeta: ${soles(resumen.ingresos_tarjeta)}`
              : 'Cobros digitales'}
          </p>
        </div>

        {/* 3. Total vendido hoy */}
        <div className="rounded-lg border border-line/70 bg-ink/50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Total vendido hoy
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-ok tabular-nums">
            {soles(resumen.total_ingresos)}
          </p>
          <p className="mt-2 border-t border-line/60 pt-2 text-[11px] text-muted tabular-nums">
            {typeof cantidadCobros === 'number'
              ? `${cantidadCobros} ${cantidadCobros === 1 ? 'cobro activo' : 'cobros activos'}`
              : 'Ingresos del turno'}
          </p>
        </div>

        {/* 4. Gastos y retiros */}
        <div className="rounded-lg border border-line/70 bg-ink/50 p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Gastos y retiros
          </p>
          <p
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
              resumen.total_egresos > 0 ? 'text-bad' : 'text-bone'
            }`}
          >
            {soles(resumen.total_egresos)}
          </p>
          <p className="mt-2 border-t border-line/60 pt-2 text-[11px] text-muted">
            Salidas del turno
          </p>
        </div>
      </div>

      {/* Barra horizontal compacta de medios de pago */}
      <div className="space-y-2.5 rounded-lg border border-line/60 bg-ink/35 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Medios de pago
          </span>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-muted">
              <span className="h-2 w-2 rounded-full bg-ok" />
              Efectivo: <strong className="font-mono text-bone">{soles(resumen.ingresos_efectivo)}</strong>
              {totalIng > 0 && <span className="text-[11px]">({pctEfec}%)</span>}
            </span>
            <span className="inline-flex items-center gap-1.5 text-muted">
              <span className="h-2 w-2 rounded-full bg-purple-500" />
              Yape / Plin: <strong className="font-mono text-bone">{soles(yapePlin)}</strong>
              {totalIng > 0 && <span className="text-[11px]">({pctYapePlin}%)</span>}
            </span>
            {(resumen.ingresos_tarjeta > 0 || pctTarj > 0) && (
              <span className="inline-flex items-center gap-1.5 text-muted">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                Tarjeta: <strong className="font-mono text-bone">{soles(resumen.ingresos_tarjeta)}</strong>
                {totalIng > 0 && <span className="text-[11px]">({pctTarj}%)</span>}
              </span>
            )}
          </div>
        </div>

        <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-2">
          {totalIng === 0 ? (
            <div className="h-full w-full bg-line/40" />
          ) : (
            <>
              {pctEfec > 0 && (
                <div
                  className="bar-fill h-full bg-ok"
                  style={{ width: `${pctEfec}%` }}
                  title={`Efectivo: ${pctEfec}%`}
                />
              )}
              {pctYapePlin > 0 && (
                <div
                  className="bar-fill h-full bg-purple-500"
                  style={{ width: `${pctYapePlin}%` }}
                  title={`Yape / Plin: ${pctYapePlin}%`}
                />
              )}
              {pctTarj > 0 && (
                <div
                  className="bar-fill h-full bg-amber-400"
                  style={{ width: `${pctTarj}%` }}
                  title={`Tarjeta: ${pctTarj}%`}
                />
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

type FiltroMov = 'todos' | 'ingresos' | 'egresos' | 'efectivo' | 'digital';

/**
 * Tabla de movimientos del turno con filtros rápidos y anulación (soft delete).
 */
export function CashClosureTable({ movimientos, onAnular }: TableProps) {
  const [anulandoId, setAnulandoId] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [procesando, setProcesando] = useState(false);
  const [filtro, setFiltro] = useState<FiltroMov>('todos');
  const [busqueda, setBusqueda] = useState('');

  const movimientosFiltrados = useMemo(() => {
    return movimientos.filter((m) => {
      if (filtro === 'ingresos' && m.tipo !== 'INGRESO') return false;
      if (filtro === 'egresos' && m.tipo !== 'EGRESO') return false;
      if (filtro === 'efectivo' && m.metodo !== 'Efectivo') return false;
      if (filtro === 'digital' && m.metodo === 'Efectivo') return false;
      if (busqueda.trim()) {
        const q = busqueda.trim().toLowerCase();
        const coincideConcepto = m.concepto.toLowerCase().includes(q);
        const coincideCliente = (m.cliente_nombre ?? '').toLowerCase().includes(q);
        if (!coincideConcepto && !coincideCliente) return false;
      }
      return true;
    });
  }, [movimientos, filtro, busqueda]);

  const motivoValido = motivo.trim().length >= 4;

  async function confirmarAnulacion(id: string) {
    if (motivo.trim().length < 4) return;
    setProcesando(true);
    try {
      await onAnular(id, motivo.trim());
      setAnulandoId(null);
      setMotivo('');
    } finally {
      setProcesando(false);
    }
  }

  return (
    <section aria-label="Movimientos del turno" className="panel-card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="section-title text-lg">Cobros y gastos de hoy</h2>
          <p className="text-xs text-muted tabular-nums">
            Mostrando {movimientosFiltrados.length} de {movimientos.length} operaciones registradas
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="text"
              placeholder="Filtrar concepto o cliente..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="field !min-h-8 !w-48 !pl-8 !pr-6 !text-xs"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-bone"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-md border border-line bg-ink/60 p-1">
            <Filter size={12} className="ml-1.5 mr-1 text-muted" />
            {(
              [
                { id: 'todos', label: 'Todos' },
                { id: 'ingresos', label: 'Cobros' },
                { id: 'egresos', label: 'Gastos' },
                { id: 'efectivo', label: 'Efectivo' },
                { id: 'digital', label: 'Digital' },
              ] as { id: FiltroMov; label: string }[]
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFiltro(f.id)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                  filtro === f.id
                    ? 'bg-brand text-ink font-semibold'
                    : 'text-muted hover:text-bone'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {movimientosFiltrados.length === 0 ? (
        <p className="rounded-md border border-line/60 bg-ink/40 px-4 py-8 text-center text-sm text-muted">
          {movimientos.length === 0
            ? 'Aún no hay cobros ni gastos registrados hoy.'
            : 'Ningún movimiento coincide con el filtro seleccionado.'}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-ink/40">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-line bg-surface-2/80 text-xs font-semibold uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2.5">Hora</th>
                <th className="px-4 py-2.5">Tipo</th>
                <th className="px-4 py-2.5">Concepto</th>
                <th className="px-4 py-2.5">Método</th>
                <th className="px-4 py-2.5 text-right">Monto</th>
                <th className="px-4 py-2.5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {movimientosFiltrados.map((m) => {
                const anulado = m.estado === 'ANULADO';
                const pidiendoMotivo = anulandoId === m.id;
                return (
                  <tr
                    key={m.id}
                    className={
                      anulado
                        ? 'bg-surface/30 text-muted opacity-75'
                        : 'bg-surface/80 transition-colors hover:bg-surface-2/50'
                    }
                  >
                    <td
                      className={`whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted ${
                        anulado ? 'line-through' : ''
                      }`}
                    >
                      {horaLima(m.fecha_hora)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${
                          m.tipo === 'INGRESO'
                            ? 'bg-ok/15 text-ok ring-1 ring-ok/30'
                            : 'bg-bad/15 text-bad ring-1 ring-bad/30'
                        }`}
                      >
                        {m.tipo === 'INGRESO' ? 'Cobro' : 'Gasto'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`font-medium ${
                          anulado ? 'text-muted line-through' : 'text-bone'
                        }`}
                      >
                        {m.concepto}
                      </span>
                      {m.cliente_nombre && (
                        <span
                          className={`ml-2 text-xs text-muted ${
                            anulado ? 'line-through' : ''
                          }`}
                        >
                          · {m.cliente_nombre}
                        </span>
                      )}
                      {anulado && m.motivo_anulacion && (
                        <span className="mt-0.5 block text-xs font-medium text-bad">
                          Motivo: {m.motivo_anulacion}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="rounded bg-surface-2 px-2 py-0.5 font-mono text-xs text-bone">
                        {m.metodo}
                      </span>
                    </td>
                    <td
                      className={`whitespace-nowrap px-4 py-2.5 text-right font-mono font-bold tabular-nums ${
                        anulado
                          ? 'text-muted line-through'
                          : m.tipo === 'EGRESO'
                          ? 'text-bad'
                          : 'text-bone'
                      }`}
                    >
                      {m.tipo === 'EGRESO' ? '− ' : ''}
                      {soles(m.monto)}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {anulado ? (
                        <span className="inline-block rounded bg-bad/15 px-2 py-0.5 text-[11px] font-semibold text-bad">
                          Anulado
                        </span>
                      ) : pidiendoMotivo ? (
                        <div className="flex items-center justify-end gap-1.5">
                          <input
                            type="text"
                            placeholder="Motivo (mín. 4 caracteres)"
                            value={motivo}
                            onChange={(e) => setMotivo(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && motivoValido && !procesando) {
                                e.preventDefault();
                                void confirmarAnulacion(m.id);
                              } else if (e.key === 'Escape') {
                                setAnulandoId(null);
                                setMotivo('');
                              }
                            }}
                            className="field !min-h-8 !w-48 !px-2.5 text-xs"
                            autoFocus
                          />
                          <button
                            type="button"
                            disabled={procesando || !motivoValido}
                            onClick={() => confirmarAnulacion(m.id)}
                            className="btn btn-secondary !min-h-8 !px-2"
                            title={motivoValido ? 'Confirmar anulación' : 'Escribe al menos 4 caracteres'}
                          >
                            <Check size={14} strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAnulandoId(null);
                              setMotivo('');
                            }}
                            className="btn btn-ghost !min-h-8 !px-2"
                            title="Cancelar"
                          >
                            <X size={14} strokeWidth={1.75} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setAnulandoId(m.id);
                            setMotivo('');
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-muted transition-colors hover:text-bad"
                        >
                          <Ban size={13} strokeWidth={1.75} />
                          Anular
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
