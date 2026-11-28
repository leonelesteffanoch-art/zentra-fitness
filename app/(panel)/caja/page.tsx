'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  Loader2,
  Lock,
  ShoppingBag,
  Unlock,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { CashClosureTable, CashSummaryStrip } from '@/components/CashClosureTable';
import { Portal } from '@/components/Portal';
import { PosPanel } from '@/components/PosPanel';
import { ToastBanner } from '@/components/ToastBanner';
import {
  abrirTurno,
  anularMovimiento,
  asegurarTurnoAbierto,
  cerrarTurno,
  listarProductos,
  movimientosDeTurno,
  registrarEgreso,
  resumenTurno,
  turnoAbierto,
  turnoSegunHoraLima,
} from '@/services/cajaService';
import { soles } from '@/lib/formato';
import type {
  CierreTurnoResultado,
  MetodoPago,
  MovimientoCaja,
  Producto,
  ResumenTurno,
  TurnoCaja,
  TurnoNombre,
} from '@/types';

const METODOS: MetodoPago[] = ['Efectivo', 'Yape', 'Plin', 'Tarjeta'];

export default function CajaPage() {
  const { perfil } = useAuth();
  const gymId = perfil?.gym_id;

  const [cargando, setCargando] = useState(true);
  const [turno, setTurno] = useState<TurnoCaja | null>(null);
  const [resumen, setResumen] = useState<ResumenTurno | null>(null);
  const [movimientos, setMovimientos] = useState<MovimientoCaja[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [ultimoCierre, setUltimoCierre] = useState<CierreTurnoResultado | null>(null);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);
  const [tab, setTab] = useState<'vender' | 'resumen'>('vender');

  // Estado formulario Apertura
  const [turnoNombre, setTurnoNombre] = useState<TurnoNombre>('Mañana');
  const [fondoInicial, setFondoInicial] = useState('0');
  const [mostrarOpcionesApertura, setMostrarOpcionesApertura] = useState(false);
  const [abriendo, setAbriendo] = useState(false);

  // Estado modal/drawer Egreso
  const [mostrarEgreso, setMostrarEgreso] = useState(false);
  const [conceptoEgreso, setConceptoEgreso] = useState('');
  const [montoEgreso, setMontoEgreso] = useState('');
  const [metodoEgreso, setMetodoEgreso] = useState<MetodoPago>('Efectivo');
  const [guardandoEgreso, setGuardandoEgreso] = useState(false);

  // Estado modal Cierre
  const [mostrarCierre, setMostrarCierre] = useState(false);
  const [efectivoReal, setEfectivoReal] = useState('');
  const [obsCierre, setObsCierre] = useState('');
  const [cerrando, setCerrando] = useState(false);

  const cargarTodo = useCallback(
    async (autoAbrir = false) => {
      if (!gymId) return;
      try {
        const [t, prods] = await Promise.all([
          autoAbrir ? asegurarTurnoAbierto(gymId) : turnoAbierto(gymId),
          listarProductos(gymId),
        ]);
        const [res, movs] = t
          ? await Promise.all([
              resumenTurno(t.id, Number(t.fondo_inicial) || 0),
              movimientosDeTurno(t.id),
            ])
          : [null, [] as MovimientoCaja[]];
        setTurno(t);
        setProductos(prods);
        setResumen(res);
        setMovimientos(movs);
      } catch (e) {
        setAviso({
          tipo: 'error',
          texto: e instanceof Error ? e.message : 'No se pudo cargar la caja',
        });
      } finally {
        setCargando(false);
      }
    },
    [gymId]
  );

  useEffect(() => {
    if (!gymId) return;
    let cancelado = false;
    Promise.all([asegurarTurnoAbierto(gymId), listarProductos(gymId)])
      .then(async ([t, prods]) => {
        const [res, movs] = t
          ? await Promise.all([
              resumenTurno(t.id, Number(t.fondo_inicial) || 0),
              movimientosDeTurno(t.id),
            ])
          : [null, [] as MovimientoCaja[]];
        if (cancelado) return;
        setTurno(t);
        setProductos(prods);
        setResumen(res);
        setMovimientos(movs);
      })
      .catch((e: unknown) => {
        if (!cancelado) {
          setAviso({
            tipo: 'error',
            texto: e instanceof Error ? e.message : 'No se pudo cargar la caja',
          });
        }
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [gymId]);

  async function handleAbrirRapido() {
    setAviso(null);
    setUltimoCierre(null);
    setAbriendo(true);
    const turnoAuto = turnoSegunHoraLima();
    try {
      await abrirTurno(turnoAuto, 0);
      setTab('vender');
      setAviso({ tipo: 'ok', texto: `Caja lista · Turno ${turnoAuto} iniciado` });
      await cargarTodo();
    } catch (err) {
      setAviso({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo iniciar la caja',
      });
    } finally {
      setAbriendo(false);
    }
  }

  async function handleAbrirTurno(e: FormEvent) {
    e.preventDefault();
    setAviso(null);
    setUltimoCierre(null);
    const fondo = Number(fondoInicial);
    if (Number.isNaN(fondo) || fondo < 0) {
      setAviso({ tipo: 'error', texto: 'Ingresa un sencillo inicial válido' });
      return;
    }
    setAbriendo(true);
    try {
      await abrirTurno(turnoNombre, fondo);
      setTab('vender');
      setAviso({ tipo: 'ok', texto: `Turno ${turnoNombre} iniciado con ${soles(fondo)}` });
      await cargarTodo();
    } catch (err) {
      setAviso({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al iniciar la caja',
      });
    } finally {
      setAbriendo(false);
    }
  }

  async function handleRegistrarEgreso(e: FormEvent) {
    e.preventDefault();
    setAviso(null);
    const monto = Number(montoEgreso);
    if (!conceptoEgreso.trim() || Number.isNaN(monto) || monto <= 0) {
      setAviso({ tipo: 'error', texto: 'Completa el concepto y un monto mayor a 0' });
      return;
    }
    setGuardandoEgreso(true);
    try {
      await registrarEgreso(conceptoEgreso.trim(), monto, metodoEgreso);
      setConceptoEgreso('');
      setMontoEgreso('');
      setMostrarEgreso(false);
      setAviso({
        tipo: 'ok',
        texto: `Gasto registrado: ${conceptoEgreso.trim()} (${soles(monto)})`,
      });
      await cargarTodo();
    } catch (err) {
      setAviso({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'Error al registrar gasto',
      });
    } finally {
      setGuardandoEgreso(false);
    }
  }

  async function handleAnular(id: string, motivo: string) {
    setAviso(null);
    try {
      await anularMovimiento(id, motivo);
      setAviso({ tipo: 'ok', texto: 'Registro anulado correctamente' });
      await cargarTodo();
    } catch (err) {
      setAviso({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo anular el registro',
      });
    }
  }

  async function handleCerrarTurno(e: FormEvent) {
    e.preventDefault();
    if (!turno) return;
    const real = Number(efectivoReal);
    if (efectivoReal.trim() === '' || Number.isNaN(real) || real < 0) {
      setAviso({ tipo: 'error', texto: 'Ingresa la plata contada en el cajón' });
      return;
    }
    setCerrando(true);
    setAviso(null);
    try {
      const resultado = await cerrarTurno(turno.id, real, obsCierre.trim() || undefined);
      setUltimoCierre(resultado);
      setMostrarCierre(false);
      setEfectivoReal('');
      setObsCierre('');
      setAviso({ tipo: 'ok', texto: 'Día cerrado correctamente' });
      await cargarTodo();
    } catch (err) {
      setAviso({
        tipo: 'error',
        texto: err instanceof Error ? err.message : 'No se pudo cerrar el día',
      });
    } finally {
      setCerrando(false);
    }
  }

  if (cargando) {
    return (
      <div className="flex justify-center py-20 text-muted" role="status">
        <Loader2 className="animate-spin" strokeWidth={1.5} />
        <span className="sr-only">Cargando caja</span>
      </div>
    );
  }

  const diferenciaPrevia =
    resumen && efectivoReal.trim() !== ''
      ? Math.round((Number(efectivoReal) - resumen.efectivo_esperado) * 100) / 100
      : null;

  const otrosMediosHoy = resumen
    ? resumen.ingresos_yape + resumen.ingresos_plin + resumen.ingresos_tarjeta
    : 0;
  const cantidadCobrosActivos = movimientos.filter(
    (m) => m.estado === 'ACTIVO' && m.tipo === 'INGRESO'
  ).length;

  return (
    <div className="panel-fade-in space-y-6">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line/70 pb-5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-muted">
            Ventas en mostrador y control de caja
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-3">
            <h1 className="font-display text-4xl tracking-wide sm:text-5xl">CAJA Y VENTAS</h1>
            {turno ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-ok/30 bg-ok/15 px-3 py-1 text-xs font-semibold text-ok">
                <span className="h-2 w-2 rounded-full bg-ok animate-pulse" />
                <Unlock size={13} strokeWidth={1.75} />
                Caja abierta · Turno {turno.turno}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-warn/30 bg-warn/15 px-3 py-1 text-xs font-semibold text-warn">
                <Lock size={13} strokeWidth={1.75} />
                Caja cerrada
              </span>
            )}
          </div>
        </div>

        {turno && resumen && (
          <div
            role="tablist"
            aria-label="Secciones de caja"
            className="grid w-full grid-cols-2 gap-1.5 rounded-lg border border-line bg-surface p-1.5 sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'vender'}
              onClick={() => setTab('vender')}
              className={`flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors ${
                tab === 'vender'
                  ? 'bg-brand text-ink shadow-xs'
                  : 'text-muted hover:bg-surface-2 hover:text-bone'
              }`}
            >
              <ShoppingBag size={16} strokeWidth={1.85} />
              Vender
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'resumen'}
              onClick={() => setTab('resumen')}
              className={`flex items-center justify-center gap-2 rounded-md px-4 py-2 text-sm font-semibold transition-colors ${
                tab === 'resumen'
                  ? 'bg-brand text-ink shadow-xs'
                  : 'text-muted hover:bg-surface-2 hover:text-bone'
              }`}
            >
              <Wallet size={16} strokeWidth={1.85} />
              <span>Resumen de hoy</span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-xs tabular-nums ${
                  tab === 'resumen'
                    ? 'bg-ink/20 text-ink'
                    : 'bg-surface-2 text-bone'
                }`}
              >
                {soles(resumen.total_ingresos)}
              </span>
            </button>
          </div>
        )}
      </div>

      <ToastBanner aviso={aviso} onClose={() => setAviso(null)} />

      {/* Resumen del último cierre recién ejecutado */}
      {ultimoCierre && !turno && (
        <section className="panel-card panel-fade-in p-6">
          <h2 className="section-title text-lg">Resumen del cierre</h2>
          <dl className="mt-4 grid grid-cols-2 gap-4 tabular-nums sm:grid-cols-4">
            <div className="rounded-md bg-ink/50 p-3">
              <dt className="text-xs text-muted">Plata esperada en cajón</dt>
              <dd className="mt-0.5 font-mono text-xl font-bold text-bone">
                {soles(ultimoCierre.efectivo_esperado)}
              </dd>
            </div>
            <div className="rounded-md bg-ink/50 p-3">
              <dt className="text-xs text-muted">Plata contada</dt>
              <dd className="mt-0.5 font-mono text-xl font-bold text-bone">
                {soles(ultimoCierre.efectivo_real)}
              </dd>
            </div>
            <div className="rounded-md bg-ink/50 p-3">
              <dt className="text-xs text-muted">Diferencia</dt>
              <dd
                className={`mt-0.5 font-mono text-xl font-bold ${
                  ultimoCierre.diferencia === 0
                    ? 'text-ok'
                    : ultimoCierre.diferencia > 0
                    ? 'text-warn'
                    : 'text-bad'
                }`}
              >
                {ultimoCierre.diferencia > 0 ? '+ ' : ''}
                {soles(ultimoCierre.diferencia)}
              </dd>
            </div>
            <div className="rounded-md bg-ink/50 p-3">
              <dt className="text-xs text-muted">Total vendido</dt>
              <dd className="mt-0.5 font-mono text-xl font-bold text-bone">
                {soles(ultimoCierre.total_ingresos)}
              </dd>
            </div>
          </dl>
        </section>
      )}

      {/* ESTADO 1: Caja cerrada manualmente -> Apertura simple en 1 clic */}
      {!turno && (
        <section className="panel-card mx-auto max-w-md space-y-5 p-6 sm:p-8">
          <div>
            <h2 className="section-title text-xl">Empezar caja hoy</h2>
            <p className="mt-1 text-sm text-muted">
              Pulsa el botón para empezar a vender al instante, sin llenar formularios.
            </p>
          </div>

          <button
            type="button"
            disabled={abriendo}
            onClick={() => void handleAbrirRapido()}
            className="btn btn-primary w-full !min-h-12 text-base font-bold"
          >
            {abriendo ? (
              <Loader2 size={18} strokeWidth={1.75} className="animate-spin" />
            ) : (
              <Unlock size={18} strokeWidth={1.75} />
            )}
            Empezar caja hoy (S/ 0)
          </button>

          <div className="border-t border-line/70 pt-3">
            <button
              type="button"
              onClick={() => setMostrarOpcionesApertura((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-medium text-muted hover:text-bone"
            >
              <span>¿Empiezas con sencillo o quieres elegir turno?</span>
              <ChevronDown
                size={15}
                className={`transition-transform ${mostrarOpcionesApertura ? 'rotate-180' : ''}`}
              />
            </button>

            {mostrarOpcionesApertura && (
              <form onSubmit={handleAbrirTurno} className="mt-4 space-y-4">
                <fieldset>
                  <legend className="label">Turno</legend>
                  <div className="grid grid-cols-2 gap-2">
                    {(['Mañana', 'Tarde'] as TurnoNombre[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTurnoNombre(t)}
                        aria-pressed={turnoNombre === t}
                        className={`rounded-md py-2 text-sm font-semibold transition-all ${
                          turnoNombre === t
                            ? 'bg-brand text-ink shadow-xs'
                            : 'border border-line bg-surface-2 text-muted hover:text-bone'
                        }`}
                      >
                        Turno {t}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <div>
                  <label htmlFor="fondo-inicial" className="label">
                    Sencillo inicial en efectivo (S/)
                  </label>
                  <input
                    id="fondo-inicial"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.50"
                    required
                    value={fondoInicial}
                    onChange={(e) => setFondoInicial(e.target.value)}
                    className="field !bg-surface-2 font-mono text-lg tabular-nums"
                  />
                  <div className="mt-2 flex gap-1.5">
                    {[0, 20, 50, 100].map((monto) => (
                      <button
                        key={monto}
                        type="button"
                        onClick={() => setFondoInicial(String(monto))}
                        className="rounded border border-line bg-ink/60 px-2.5 py-1 font-mono text-xs text-muted hover:border-brand/50 hover:text-bone"
                      >
                        S/ {monto}
                      </button>
                    ))}
                  </div>
                </div>

                <button type="submit" disabled={abriendo} className="btn btn-secondary w-full !min-h-10">
                  {abriendo && <Loader2 size={16} strokeWidth={1.75} className="animate-spin" />}
                  Iniciar Turno {turnoNombre} con {soles(Number(fondoInicial) || 0)}
                </button>
              </form>
            )}
          </div>
        </section>
      )}

      {/* ESTADO 2: Turno abierto -> 2 pestañas claras (Vender / Resumen de hoy) */}
      {turno && resumen && (
        <>
          {tab === 'vender' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line/80 bg-surface px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 tabular-nums">
                  <span className="font-semibold text-bone">Hoy:</span>
                  <span className="rounded-md bg-ok/10 px-2.5 py-1 text-muted ring-1 ring-ok/25">
                    Efectivo{' '}
                    <strong className="font-mono text-ok">
                      {soles(resumen.ingresos_efectivo)}
                    </strong>
                  </span>
                  <span className="rounded-md bg-purple-500/10 px-2.5 py-1 text-muted ring-1 ring-purple-500/25">
                    Yape / Plin{' '}
                    <strong className="font-mono text-purple-300">
                      {soles(otrosMediosHoy)}
                    </strong>
                  </span>
                  <span className="rounded-md bg-brand/10 px-2.5 py-1 text-muted ring-1 ring-brand/25">
                    Total{' '}
                    <strong className="font-mono text-brand">
                      {soles(resumen.total_ingresos)}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('resumen')}
                  className="font-semibold text-brand hover:underline"
                >
                  Ver resumen →
                </button>
              </div>

              <PosPanel
                productos={productos}
                onVentaCompletada={async (msg) => {
                  setAviso({ tipo: 'ok', texto: msg });
                  await cargarTodo();
                }}
              />
            </div>
          ) : (
            <div className="space-y-6">
              <CashSummaryStrip
                turno={turno}
                resumen={resumen}
                cantidadCobros={cantidadCobrosActivos}
                onRegistrarGasto={() => setMostrarEgreso(true)}
                onCerrarDia={() => {
                  setMostrarCierre(true);
                  setEfectivoReal(resumen.efectivo_esperado.toFixed(2));
                }}
              />
              <CashClosureTable movimientos={movimientos} onAnular={handleAnular} />
            </div>
          )}
        </>
      )}

      {/* Modal: Registrar Gasto o Retiro */}
      {mostrarEgreso && turno && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="egreso-modal-titulo"
              className="panel-card modal-animate max-h-[92vh] w-full max-w-md overflow-y-auto p-6"
            >
            <div className="mb-5 flex items-start justify-between">
              <div>
                <h2 id="egreso-modal-titulo" className="section-title text-xl">
                  Registrar gasto o retiro
                </h2>
                <p className="mt-0.5 text-xs text-muted">
                  Salidas de plata durante el turno actual
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMostrarEgreso(false)}
                className="btn btn-ghost !min-h-8 !px-2"
                aria-label="Cerrar"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>

            <form onSubmit={handleRegistrarEgreso} className="space-y-4">
              <div className="space-y-1.5">
                <span className="label">Motivo rápido</span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConceptoEgreso('Retiro de efectivo por el dueño');
                      setMetodoEgreso('Efectivo');
                      if (resumen && resumen.efectivo_esperado > 0) {
                        setMontoEgreso(resumen.efectivo_esperado.toFixed(2));
                      }
                    }}
                    className="rounded-md bg-surface-2 px-2.5 py-1 text-xs font-medium text-bone hover:bg-line"
                  >
                    Retiro por el dueño
                  </button>
                  <button
                    type="button"
                    onClick={() => setConceptoEgreso('Limpieza / insumos del gimnasio')}
                    className="rounded-md bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted hover:text-bone"
                  >
                    Limpieza / insumos
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="egreso-concepto" className="label">
                  Concepto del gasto o retiro
                </label>
                <input
                  id="egreso-concepto"
                  type="text"
                  required
                  autoFocus
                  placeholder="Ej: Compra de lejía, garrafón de agua, pasaje..."
                  value={conceptoEgreso}
                  onChange={(e) => setConceptoEgreso(e.target.value)}
                  className="field !bg-surface-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="egreso-monto" className="label">
                    Monto (S/)
                  </label>
                  <input
                    id="egreso-monto"
                    type="number"
                    inputMode="decimal"
                    min="0.10"
                    step="0.10"
                    required
                    placeholder="0.00"
                    value={montoEgreso}
                    onChange={(e) => setMontoEgreso(e.target.value)}
                    className="field !bg-surface-2 tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="egreso-metodo" className="label">
                    Sale de
                  </label>
                  <select
                    id="egreso-metodo"
                    value={metodoEgreso}
                    onChange={(e) => setMetodoEgreso(e.target.value as MetodoPago)}
                    className="field !bg-surface-2"
                  >
                    {METODOS.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-line/80 pt-4">
                <button
                  type="button"
                  onClick={() => setMostrarEgreso(false)}
                  className="btn btn-ghost"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={guardandoEgreso} className="btn btn-primary">
                  {guardandoEgreso && (
                    <Loader2 size={16} strokeWidth={1.5} className="animate-spin" />
                  )}
                  Guardar gasto
                </button>
              </div>
            </form>
            </div>
          </div>
        </Portal>
      )}

      {/* Modal: Cerrar Día */}
      {mostrarCierre && turno && resumen && (
        <Portal>
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-6">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="cierre-modal-titulo"
              className="panel-card modal-animate max-h-[92vh] w-full max-w-md overflow-y-auto p-6"
            >
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 id="cierre-modal-titulo" className="section-title text-xl">
                  Cerrar día (Turno {turno.turno})
                </h2>
                <p className="mt-1 text-xs text-muted tabular-nums">
                  Plata esperada en cajón: <strong className="text-bone">{soles(resumen.efectivo_esperado)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMostrarCierre(false)}
                className="btn btn-ghost !min-h-8 !px-2"
                aria-label="Cerrar"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>

            <form onSubmit={handleCerrarTurno} className="space-y-4">
              <div>
                <label htmlFor="efectivo-real" className="label">
                  ¿Cuánta plata contaste en el cajón? (S/)
                </label>
                <input
                  id="efectivo-real"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.10"
                  required
                  autoFocus
                  value={efectivoReal}
                  onChange={(e) => setEfectivoReal(e.target.value)}
                  className="field !bg-surface-2 text-lg tabular-nums"
                />
                {diferenciaPrevia !== null && (
                  <p
                    className={`mt-1.5 text-xs font-semibold tabular-nums ${
                      diferenciaPrevia === 0
                        ? 'text-ok'
                        : diferenciaPrevia > 0
                        ? 'text-warn'
                        : 'text-bad'
                    }`}
                  >
                    {diferenciaPrevia === 0
                      ? 'Cuadre exacto (S/ 0.00)'
                      : diferenciaPrevia > 0
                      ? `Sobrante: + ${soles(diferenciaPrevia)}`
                      : `Faltante: ${soles(diferenciaPrevia)}`}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="obs-cierre" className="label">
                  Observaciones (opcional)
                </label>
                <input
                  id="obs-cierre"
                  type="text"
                  placeholder="Ej: Se dejó S/ 50 de sencillo para mañana"
                  value={obsCierre}
                  onChange={(e) => setObsCierre(e.target.value)}
                  className="field !bg-surface-2"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-line/80 pt-4">
                <button
                  type="button"
                  onClick={() => setMostrarCierre(false)}
                  className="btn btn-ghost"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={cerrando} className="btn btn-primary">
                  {cerrando && <Loader2 size={16} strokeWidth={1.5} className="animate-spin" />}
                  Confirmar cierre del día
                </button>
              </div>
            </form>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
