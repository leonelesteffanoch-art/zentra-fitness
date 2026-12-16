'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Dumbbell,
  Layers,
  Loader2,
  MessageCircle,
  Package,
  PieChart,
  Shield,
  ShieldAlert,
  ShoppingBag,
  Target,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { useAuth } from '@/components/AuthProvider';
import { DonutChart } from '@/components/AdminCharts';
import { AdminDailyCalendar } from '@/components/AdminDailyCalendar';
import { CatalogManager } from '@/components/CatalogManager';
import { GymStatsSection } from '@/components/GymStatsSection';
import { StaffManager } from '@/components/StaffManager';
import { ToastBanner } from '@/components/ToastBanner';
import { supabase } from '@/lib/supabase';
import {
  listarProductos,
  movimientosParaExport,
  obtenerEstadisticasAdmin,
  resumenPeriodo,
  type ComparativaMeses,
  type ControlCajaResumen,
  type DesgloseCategoria,
  type DesglosePlan,
  type DesgloseProducto,
} from '@/services/cajaService';
import {
  listarPlanes,
  obtenerAccionablesPadron,
  type AccionablesPadron,
} from '@/services/sociosService';
import {
  formatearFechaDMY,
  formatearNombreSocio,
  hoyLima,
  soles,
  sumarDias,
} from '@/lib/formato';
import type {
  MetodoPago,
  MovimientoExport,
  Plan,
  Producto,
  ResumenPeriodoFila,
} from '@/types';

export default function AdminPage() {
  const { perfil, loading } = useAuth();
  const router = useRouter();
  const gymId = perfil?.gym_id;

  const [desde, setDesde] = useState(() => sumarDias(hoyLima(), -30));
  const [hasta, setHasta] = useState(() => hoyLima());

  const [cargando, setCargando] = useState(true);
  const [exportando, setExportando] = useState(false);
  const [resumen, setResumen] = useState<ResumenPeriodoFila[]>([]);
  const [planes, setPlanes] = useState<Plan[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [comparativa, setComparativa] = useState<ComparativaMeses | null>(null);
  const [desglosePlanes, setDesglosePlanes] = useState<DesglosePlan[]>([]);
  const [desgloseProds, setDesgloseProds] = useState<DesgloseProducto[]>([]);
  const [categorias, setCategorias] = useState<DesgloseCategoria[]>([]);
  const [controlCaja, setControlCaja] = useState<ControlCajaResumen | null>(null);
  const [accionables, setAccionables] = useState<AccionablesPadron | null>(null);
  const [leadsNuevos, setLeadsNuevos] = useState(0);
  const [tabAccion, setTabAccion] = useState<'deudas' | 'renovar' | 'inactivos'>('deudas');
  const [pestana, setPestana] = useState<'resumen' | 'analisis' | 'catalogo' | 'personal'>('resumen');
  const [diaSeleccionado, setDiaSeleccionado] = useState<string | null>(null);
  const [recargaCalendario, setRecargaCalendario] = useState(0);
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  useEffect(() => {
    if (!loading && perfil && perfil.rol !== 'admin') {
      router.replace('/recepcion');
    }
  }, [loading, perfil, router]);

  const recargarCatalogos = useCallback(async () => {
    if (!gymId) return;
    const [pls, prods] = await Promise.all([
      listarPlanes(gymId, true),
      listarProductos(gymId, true),
    ]);
    setPlanes(pls);
    setProductos(prods);
  }, [gymId]);

  const consultarPeriodo = useCallback(
    async (fDesde: string, fHasta: string) => {
      if (!fDesde || !fHasta || fDesde > fHasta || !gymId) return;
      setCargando(true);
      try {
        const [filas, stats] = await Promise.all([
          resumenPeriodo(fDesde, fHasta),
          obtenerEstadisticasAdmin(gymId, fDesde, fHasta),
        ]);
        setResumen(filas);
        setComparativa(stats.comparativa);
        setDesglosePlanes(stats.planes);
        setDesgloseProds(stats.productos);
        setCategorias(stats.categorias);
        setControlCaja(stats.controlCaja);
      } catch (e) {
        setAviso({
          tipo: 'error',
          texto: e instanceof Error ? e.message : 'Error al consultar finanzas',
        });
      } finally {
        setCargando(false);
      }
    },
    [gymId]
  );

  useEffect(() => {
    if (!gymId || perfil?.rol !== 'admin') return;
    let cancelado = false;
    Promise.all([
      resumenPeriodo(desde, hasta),
      listarPlanes(gymId, true),
      listarProductos(gymId, true),
      obtenerEstadisticasAdmin(gymId, desde, hasta),
    ])
      .then(([filas, pls, prods, stats]) => {
        if (cancelado) return;
        setResumen(filas);
        setPlanes(pls);
        setProductos(prods);
        setComparativa(stats.comparativa);
        setDesglosePlanes(stats.planes);
        setDesgloseProds(stats.productos);
        setCategorias(stats.categorias);
        setControlCaja(stats.controlCaja);
        void obtenerAccionablesPadron(gymId, pls)
          .then((acc) => {
            if (!cancelado) setAccionables(acc);
          })
          .catch(() => null);
        void supabase.auth
          .getSession()
          .then(({ data }) => {
            const token = data.session?.access_token;
            if (!token) return null;
            return fetch('/api/leads', { headers: { Authorization: `Bearer ${token}` } }).then((r) =>
              r.json()
            );
          })
          .then((d) => {
            if (!cancelado && d && Array.isArray(d.leads)) {
              const nuevos = (
                d.leads as Array<{ estado?: string; contactado?: boolean }>
              ).filter((l) => (l.estado ?? (l.contactado ? 'CONTACTADO' : 'NUEVO')) === 'NUEVO').length;
              setLeadsNuevos(nuevos);
            }
          })
          .catch(() => null);
      })
      .catch((e: unknown) => {
        if (!cancelado) {
          setAviso({
            tipo: 'error',
            texto: e instanceof Error ? e.message : 'Error al cargar panel admin',
          });
        }
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gymId, perfil?.rol]);

  // Totales agregados a partir de las filas resumidas en PostgreSQL
  const kpis = useMemo(() => {
    let ingresos = 0;
    let egresos = 0;
    const porMetodo: Record<MetodoPago, number> = {
      Efectivo: 0,
      Yape: 0,
      Plin: 0,
      Tarjeta: 0,
    };

    for (const r of resumen) {
      const monto = Number(r.total) || 0;
      if (r.tipo === 'INGRESO') {
        ingresos += monto;
        porMetodo[r.metodo] = (porMetodo[r.metodo] ?? 0) + monto;
      } else {
        egresos += monto;
      }
    }

    return {
      ingresos,
      egresos,
      neto: ingresos - egresos,
      porMetodo,
    };
  }, [resumen]);

  function aplicarRangoRapido(diasAtras: number | 'mes') {
    const hoy = hoyLima();
    const nuevoDesde =
      diasAtras === 'mes' ? `${hoy.slice(0, 8)}01` : sumarDias(hoy, -diasAtras);
    setDesde(nuevoDesde);
    setHasta(hoy);
    void consultarPeriodo(nuevoDesde, hoy);
  }

  async function exportarExcel() {
    if (!gymId) return;
    setExportando(true);
    setAviso(null);
    try {
      const acumulado: MovimientoExport[] = [];
      let pag = 0;
      while (pag < 10) {
        const lote = await movimientosParaExport(gymId, desde, hasta, pag);
        acumulado.push(...lote);
        if (lote.length < 1000) break;
        pag += 1;
      }

      if (acumulado.length === 0) {
        setAviso({ tipo: 'error', texto: 'No hay movimientos activos en ese rango para exportar' });
        return;
      }

      const filasExcel = acumulado.map((f) => ({
        Fecha: f.Fecha ? formatearFechaDMY(f.Fecha) : f.Fecha,
        Hora: f.Hora,
        Turno: f.Turno,
        Tipo: f.Tipo,
        Concepto: f.Concepto,
        Monto: Number(f.Monto),
        Método: f['Método'],
        'Socio/Cliente': f['Socio/Cliente'],
        Responsable: f.Responsable,
      }));

      const hoja = XLSX.utils.json_to_sheet(filasExcel);
      hoja['!cols'] = [
        { wch: 12 },
        { wch: 8 },
        { wch: 10 },
        { wch: 10 },
        { wch: 30 },
        { wch: 12 },
        { wch: 12 },
        { wch: 28 },
        { wch: 20 },
      ];
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, hoja, 'Movimientos');
      XLSX.writeFile(libro, `Zentra_Fitness_Caja_${desde}_a_${hasta}.xlsx`);
      setAviso({
        tipo: 'ok',
        texto: `Excel exportado (${filasExcel.length} movimientos)`,
      });
    } catch (e) {
      setAviso({
        tipo: 'error',
        texto: e instanceof Error ? e.message : 'No se pudo exportar a Excel',
      });
    } finally {
      setExportando(false);
    }
  }

  const totalMostrador = desgloseProds.reduce((s, p) => s + p.total, 0);
  const unidadesMostrador = desgloseProds.reduce((s, p) => s + p.unidades, 0);

  const costosMap = useMemo(() => {
    const porId = new Map<string, number>();
    const porNombre = new Map<string, number>();
    for (const p of productos) {
      const c = Number(p.costo) || 0;
      porId.set(p.id, c);
      porNombre.set(p.nombre.trim().toLowerCase(), c);
    }
    return { porId, porNombre };
  }, [productos]);

  const gananciaMostrador = useMemo(() => {
    let costoTotal = 0;
    for (const vp of desgloseProds) {
      const costoUnit =
        (vp.productoId ? costosMap.porId.get(vp.productoId) : undefined) ??
        costosMap.porNombre.get(vp.nombre.trim().toLowerCase()) ??
        0;
      costoTotal += costoUnit * vp.unidades;
    }
    return Math.round((totalMostrador - costoTotal) * 100) / 100;
  }, [desgloseProds, costosMap, totalMostrador]);

  const stockBajoProductos = useMemo(
    () => productos.filter((p) => p.activo && !p.es_servicio && p.stock <= 5),
    [productos]
  );

  if (perfil && perfil.rol !== 'admin') return null;

  const metodosDonut = [
    { label: 'Efectivo', value: kpis.porMetodo.Efectivo, color: '#22c55e' },
    { label: 'Yape / Plin', value: kpis.porMetodo.Yape + kpis.porMetodo.Plin, color: '#a855f7' },
    { label: 'Tarjeta', value: kpis.porMetodo.Tarjeta, color: '#ffc21a' },
  ];

  const totalMembresiasCat =
    categorias.find((c) => c.categoria === 'MEMBRESIA')?.total ?? 0;
  const totalTiendaCat =
    categorias.find((c) => c.categoria === 'VENTA_PRODUCTO')?.total ?? 0;
  const totalCat = Math.max(1, kpis.ingresos);
  const pctMem = Math.round((totalMembresiasCat / totalCat) * 100);
  const pctTienda = Math.round((totalTiendaCat / totalCat) * 100);

  const hoy = hoyLima();
  const presetsFecha = [
    { label: 'Hoy', val: 0 as const, desdeEsp: hoy },
    { label: '7d', val: 7 as const, desdeEsp: sumarDias(hoy, -7) },
    { label: 'Este mes', val: 'mes' as const, desdeEsp: `${hoy.slice(0, 8)}01` },
    { label: '30d', val: 30 as const, desdeEsp: sumarDias(hoy, -30) },
    { label: '90d', val: 90 as const, desdeEsp: sumarDias(hoy, -90) },
  ];
  const mostrarControlesFecha = pestana === 'resumen' || pestana === 'analisis';

  return (
    <div className="panel-fade-in space-y-6">
      {/* Cabecera y Filtro de rango + Atajos rápidos */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line/70 pb-5">
        <div className="shrink-0">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-muted">
            Resumen financiero, catálogo y equipo
          </p>
          <h1 className="mt-0.5 font-display text-4xl tracking-wide sm:text-5xl">
            ADMINISTRACIÓN
          </h1>
        </div>

        {mostrarControlesFecha && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-1.5 xl:flex-nowrap">
            {/* Atajos de fecha con estado activo claro */}
            <div className="flex w-full flex-wrap items-center justify-between gap-0.5 rounded-md border border-line bg-surface p-1 sm:h-9 sm:w-auto sm:flex-nowrap sm:justify-start">
              {presetsFecha.map((preset) => {
                const activo = hasta === hoy && desde === preset.desdeEsp;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    aria-pressed={activo}
                    onClick={() => aplicarRangoRapido(preset.val)}
                    className={`flex-1 rounded px-2.5 py-1 text-center text-xs transition-colors sm:flex-initial ${
                      activo
                        ? 'bg-brand font-semibold text-ink'
                        : 'font-medium text-muted hover:bg-surface-2 hover:text-bone'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-2.5 py-2 sm:h-9 sm:w-auto sm:flex-nowrap sm:justify-start sm:gap-1.5 sm:py-0">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="admin-desde"
                  className="select-none text-[11px] font-medium text-muted"
                >
                  Desde
                </label>
                <input
                  id="admin-desde"
                  type="date"
                  value={desde}
                  onChange={(e) => {
                    const v = e.target.value;
                    setDesde(v);
                    void consultarPeriodo(v, hasta);
                  }}
                  className="border-0 bg-transparent p-0 font-mono text-xs text-bone outline-none [color-scheme:dark]"
                />
              </div>
              <span className="hidden h-4 w-px bg-line/80 sm:block" aria-hidden="true" />
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="admin-hasta"
                  className="select-none text-[11px] font-medium text-muted"
                >
                  Hasta
                </label>
                <input
                  id="admin-hasta"
                  type="date"
                  value={hasta}
                  onChange={(e) => {
                    const v = e.target.value;
                    setHasta(v);
                    void consultarPeriodo(desde, v);
                  }}
                  className="border-0 bg-transparent p-0 font-mono text-xs text-bone outline-none [color-scheme:dark]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setPestana('resumen');
                setDiaSeleccionado(hoy);
              }}
              className="btn btn-secondary h-9 !min-h-9 whitespace-nowrap !border-brand/40 !bg-brand/10 !px-3 text-xs !text-brand hover:!bg-brand/20"
              title="Abrir detalle completo de caja y asistencias de hoy"
            >
              <Calendar size={14} strokeWidth={1.75} />
              Ver hoy
            </button>

            <button
              type="button"
              disabled={exportando}
              onClick={exportarExcel}
              className="btn btn-secondary h-9 w-full !min-h-9 whitespace-nowrap !px-3 text-xs sm:w-auto"
            >
              {exportando ? (
                <Loader2 size={15} strokeWidth={1.75} className="animate-spin" />
              ) : (
                <Download size={15} strokeWidth={1.75} />
              )}
              Exportar Excel
            </button>
          </div>
        )}
      </div>

      {/* Sub-navegación sin duplicación entre secciones */}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Secciones de administración">
        {(
          [
            { id: 'resumen', label: 'Resumen', icon: <Layers size={14} /> },
            { id: 'analisis', label: 'Análisis y asistencias', icon: <BarChart3 size={14} /> },
            { id: 'catalogo', label: 'Catálogo', icon: <Package size={14} /> },
            { id: 'personal', label: 'Equipo', icon: <Shield size={14} /> },
          ] as const
        ).map((tab) => {
          const activo = pestana === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activo}
              onClick={() => setPestana(tab.id)}
              className={`flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-semibold transition-all ${
                activo
                  ? 'bg-brand text-ink shadow-xs'
                  : 'border border-line bg-surface text-muted hover:bg-surface-2 hover:text-bone'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          );
        })}
      </div>

      <ToastBanner aviso={aviso} onClose={() => setAviso(null)} />

      {pestana === 'resumen' && (
        <>
          {/* 1. Balance del período: Flujo neto + comparativa justa + origen de ingresos */}
          <section aria-label="Balance del período" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="section-title text-lg">
                Balance del período ({formatearFechaDMY(desde)} → {formatearFechaDMY(hasta)})
              </h2>
              <div className="flex items-center gap-2.5">
                {comparativa && (
                  <div
                    title={`Del 1 al ${comparativa.diasComparados}: ${comparativa.nombreMesActual} (${soles(comparativa.mesActualTotal)}) vs ${comparativa.nombreMesAnterior} (${soles(comparativa.mesAnteriorTotal)})`}
                    className="flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1 text-xs"
                  >
                    <span className="text-muted">
                      1–{comparativa.diasComparados} vs {comparativa.nombreMesAnterior}:
                    </span>
                    {comparativa.porcentajeVariacion >= 0 ? (
                      <span className="inline-flex items-center gap-0.5 font-mono font-bold text-ok">
                        <ArrowUpRight size={14} strokeWidth={2.5} />+{comparativa.porcentajeVariacion}%
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-0.5 font-mono font-bold text-bad">
                        <ArrowDownRight size={14} strokeWidth={2.5} />
                        {comparativa.porcentajeVariacion}%
                      </span>
                    )}
                  </div>
                )}
                {cargando && <Loader2 size={15} strokeWidth={1.75} className="animate-spin text-brand" />}
              </div>
            </div>

            <div className="panel-card space-y-5 p-6">
              <div className="grid items-baseline gap-6 sm:grid-cols-3">
                {/* Protagonista: Flujo neto */}
                <div className="rounded-md border border-brand/25 bg-gradient-to-br from-surface-2 to-ink p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Flujo neto en caja
                  </p>
                  <p className="mt-1 font-mono text-3xl font-bold text-brand tabular-nums sm:text-4xl">
                    {soles(kpis.neto)}
                  </p>
                </div>

                {/* Secundarios: Ingresos y Egresos */}
                <div className="rounded-md border border-line/70 bg-ink/40 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Ingresos brutos
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-ok tabular-nums sm:text-3xl">
                    {soles(kpis.ingresos)}
                  </p>
                </div>
                <div className="rounded-md border border-line/70 bg-ink/40 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Egresos y retiros
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold text-bad tabular-nums sm:text-3xl">
                    {soles(kpis.egresos)}
                  </p>
                </div>
              </div>

              {/* Origen de ingresos + Ganancia real en tienda */}
              {kpis.ingresos > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4 text-xs tabular-nums">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-muted">
                      Membresías:{' '}
                      <strong className="font-mono text-bone">{soles(totalMembresiasCat)}</strong>{' '}
                      <span className="text-[11px]">({pctMem}%)</span>
                    </span>
                    <span className="text-line">·</span>
                    <span className="text-muted">
                      Tienda / Mostrador:{' '}
                      <strong className="font-mono text-bone">{soles(totalTiendaCat)}</strong>{' '}
                      <span className="text-[11px]">({pctTienda}%)</span>
                    </span>
                  </div>
                  {totalMostrador > 0 && (
                    <span className="rounded bg-ok/10 px-2.5 py-1 font-medium text-ok">
                      Ganancia est. tienda: <strong className="font-mono">{soles(gananciaMostrador)}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 2. Centro de acción del dueño: Dinero por cobrar y clientes a contactar */}
          {accionables && (
            <section aria-label="Centro de acción" className="panel-card space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/70 pb-3">
                <div>
                  <h2 className="section-title flex items-center gap-2 text-base">
                    <AlertTriangle size={16} className="text-brand" />
                    Centro de acción · Dinero y retención
                  </h2>
                  <p className="text-xs text-muted">
                    Contacta en 1 clic a quienes deben, están por vencer o dejaron de venir
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {stockBajoProductos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPestana('catalogo')}
                      className="inline-flex items-center gap-1.5 rounded-md border border-warn/40 bg-warn/10 px-2.5 py-1 font-medium text-warn hover:bg-warn/20"
                    >
                      <Package size={13} />
                      {stockBajoProductos.length} prod. con stock bajo
                    </button>
                  )}
                  {leadsNuevos > 0 && (
                    <Link
                      href="/prospectos"
                      className="inline-flex items-center gap-1.5 rounded-md border border-brand/40 bg-brand/10 px-2.5 py-1 font-medium text-brand hover:bg-brand/20"
                    >
                      <Target size={13} />
                      {leadsNuevos} prospecto{leadsNuevos === 1 ? '' : 's'} sin atender
                    </Link>
                  )}
                </div>
              </div>

              {/* 3 selectores accionables */}
              <div className="grid gap-2.5 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setTabAccion('deudas')}
                  className={`rounded-md border p-3.5 text-left transition-colors ${
                    tabAccion === 'deudas'
                      ? 'border-bad bg-bad/10'
                      : 'border-line bg-ink/40 hover:border-line/90'
                  }`}
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-bad">
                    Deudas por cobrar ({accionables.totalDeudores})
                  </span>
                  <p className="mt-1 font-mono text-xl font-bold text-bone tabular-nums">
                    {soles(accionables.montoDeudaTotal)}
                  </p>
                  <span className="text-[11px] text-muted">Saldos pendientes en socios</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTabAccion('renovar')}
                  className={`rounded-md border p-3.5 text-left transition-colors ${
                    tabAccion === 'renovar'
                      ? 'border-warn bg-warn/10'
                      : 'border-line bg-ink/40 hover:border-line/90'
                  }`}
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-warn">
                    Por vencer / vencidos ({accionables.totalPorRenovar})
                  </span>
                  <p className="mt-1 font-mono text-xl font-bold text-bone tabular-nums">
                    ≈ {soles(accionables.valorRenovacionEstimado)}
                  </p>
                  <span className="text-[11px] text-muted">En riesgo esta semana (-7d a +3d)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTabAccion('inactivos')}
                  className={`rounded-md border p-3.5 text-left transition-colors ${
                    tabAccion === 'inactivos'
                      ? 'border-brand bg-brand/10'
                      : 'border-line bg-ink/40 hover:border-line/90'
                  }`}
                >
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brand">
                    Sin venir 7+ días ({accionables.totalInactivos})
                  </span>
                  <p className="mt-1 font-mono text-xl font-bold text-bone tabular-nums">
                    {accionables.totalInactivos} socios
                  </p>
                  <span className="text-[11px] text-muted">Activos en riesgo de abandono</span>
                </button>
              </div>

              {/* Lista de contactos rápidos según pestaña */}
              {(() => {
                const lista =
                  tabAccion === 'deudas'
                    ? accionables.conDeuda
                    : tabAccion === 'renovar'
                    ? accionables.porRenovar
                    : accionables.inactivos;

                if (lista.length === 0) {
                  return (
                    <p className="rounded-md bg-ink/40 px-4 py-5 text-center text-xs text-muted">
                      No hay socios pendientes en esta categoría.
                    </p>
                  );
                }

                return (
                  <ul className="divide-y divide-line/60 rounded-md border border-line/70 bg-ink/40">
                    {lista.map((s) => {
                      const telLimpio = (s.telefono ?? '').replace(/\D/g, '');
                      const msgWa =
                        tabAccion === 'deudas'
                          ? `Hola ${s.nombres}, te saludamos de Zentra Fitness. Te recordamos cordialmente tu saldo pendiente de ${soles(
                              s.saldo_pendiente
                            )} de tu membresía (${s.plan ?? 'plan'}). ¡Te esperamos!`
                          : tabAccion === 'renovar'
                          ? `¡Hola ${s.nombres}! Te escribimos de Zentra Fitness. Tu plan ${
                              s.plan ?? ''
                            } ${
                              s.dias_restantes !== null && s.dias_restantes < 0
                                ? `venció hace ${Math.abs(s.dias_restantes)} días`
                                : s.dias_restantes === 0
                                ? 'vence hoy'
                                : `vence en ${s.dias_restantes} días`
                            }. ¿Te ayudamos a renovarlo para que no pierdas tu ritmo?`
                          : `¡Hola ${s.nombres}! Te extrañamos en Zentra Fitness 💪 Llevas ${
                              s.diasSinVenir ?? 7
                            } días sin venir y tu membresía sigue vigente. ¡Te esperamos esta semana!`;

                      return (
                        <li
                          key={s.socio_id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-bone">
                              {formatearNombreSocio(s)}
                            </p>
                            <p className="mt-0.5 text-[11px] text-muted">
                              DNI {s.dni}
                              {s.plan && ` · ${s.plan}`}
                              {tabAccion === 'deudas' && (
                                <strong className="ml-1.5 text-bad tabular-nums">
                                  · Debe {soles(s.saldo_pendiente)}
                                </strong>
                              )}
                              {tabAccion === 'renovar' && s.dias_restantes !== null && (
                                <strong className="ml-1.5 text-warn">
                                  ·{' '}
                                  {s.dias_restantes < 0
                                    ? `Venció hace ${Math.abs(s.dias_restantes)}d`
                                    : s.dias_restantes === 0
                                    ? 'Vence hoy'
                                    : `Quedan ${s.dias_restantes}d`}
                                </strong>
                              )}
                              {tabAccion === 'inactivos' && (
                                <span className="ml-1.5 inline-flex items-center gap-1 text-warn">
                                  · <Clock size={10} /> {s.diasSinVenir}d sin asistir
                                </span>
                              )}
                            </p>
                          </div>

                          {telLimpio ? (
                            <a
                              href={`https://wa.me/51${telLimpio}?text=${encodeURIComponent(msgWa)}`}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn-secondary !min-h-8 !px-2.5 text-[11px] text-ok hover:text-ok"
                            >
                              <MessageCircle size={13} />
                              WhatsApp
                            </a>
                          ) : (
                            <span className="text-[11px] text-muted">Sin teléfono</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                );
              })()}
            </section>
          )}

          {/* 3. Control de caja: Anulaciones y descuadres en cierres */}
          {controlCaja && (
            <section aria-label="Control de caja" className="panel-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-3">
                <h2 className="section-title flex items-center gap-2 text-base">
                  <ShieldAlert size={16} className="text-brand" />
                  Control de caja del período
                </h2>
                <span className="text-xs text-muted tabular-nums">
                  {controlCaja.anulaciones.length} anulaciones ({soles(controlCaja.totalAnulado)}) ·{' '}
                  {controlCaja.turnosDescuadrados.length} cierres con diferencia
                </span>
              </div>

              {controlCaja.anulaciones.length === 0 &&
              controlCaja.turnosDescuadrados.length === 0 ? (
                <p className="mt-3 flex items-center gap-2 rounded-md bg-ok/10 px-3.5 py-2.5 text-xs font-medium text-ok">
                  <CheckCircle2 size={15} />
                  Todo cuadrado en este período: sin anulaciones ni diferencias en cierres de turno.
                </p>
              ) : (
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div>
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
                      Operaciones anuladas ({controlCaja.anulaciones.length})
                    </p>
                    {controlCaja.anulaciones.length === 0 ? (
                      <p className="rounded-md bg-ink/40 p-3 text-xs text-muted">
                        Sin anulaciones en este rango.
                      </p>
                    ) : (
                      <ul className="max-h-48 divide-y divide-line/60 overflow-y-auto rounded-md border border-line/70 bg-ink/40 text-xs">
                        {controlCaja.anulaciones.slice(0, 6).map((a) => (
                          <li key={a.id} className="flex items-start justify-between gap-2 px-3 py-2">
                            <div className="min-w-0">
                              <p className="truncate font-medium text-bone">
                                {a.concepto}
                                {a.cliente ? ` · ${a.cliente}` : ''}
                              </p>
                              <p className="text-[11px] text-bad">Motivo: {a.motivo}</p>
                            </div>
                            <span className="shrink-0 font-mono font-semibold text-muted tabular-nums">
                              {soles(a.monto)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
                      Cierres con sobrante / faltante ({controlCaja.turnosDescuadrados.length})
                    </p>
                    {controlCaja.turnosDescuadrados.length === 0 ? (
                      <p className="rounded-md bg-ink/40 p-3 text-xs text-muted">
                        Todos los turnos cerraron exactos (S/ 0.00 de diferencia).
                      </p>
                    ) : (
                      <ul className="max-h-48 divide-y divide-line/60 overflow-y-auto rounded-md border border-line/70 bg-ink/40 text-xs">
                        {controlCaja.turnosDescuadrados.slice(0, 6).map((t) => (
                          <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
                            <div className="min-w-0">
                              <p className="font-medium text-bone">
                                {formatearFechaDMY(t.fecha)} · Turno {t.turno}
                              </p>
                              {t.observaciones && (
                                <p className="truncate text-[11px] text-muted">{t.observaciones}</p>
                              )}
                            </div>
                            <span
                              className={`shrink-0 font-mono font-bold tabular-nums ${
                                t.diferencia > 0 ? 'text-warn' : 'text-bad'
                              }`}
                            >
                              {t.diferencia > 0 ? `+${soles(t.diferencia)}` : soles(t.diferencia)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 4. Calendario mensual interactivo con resumen por día */}
          {gymId && (
            <AdminDailyCalendar
              gymId={gymId}
              fechaExterna={diaSeleccionado}
              onSeleccionarDia={setDiaSeleccionado}
              refreshKey={recargaCalendario}
            />
          )}

          {/* 5. Salud general del padrón */}
          {gymId && <GymStatsSection gymId={gymId} seccion="salud" />}
        </>
      )}

      {pestana === 'analisis' && (
        <>
          {/* 2.1 Métodos de pago (pastel simple 3 categorías) + Top planes (barras horizontales claras) */}
          <div className="grid gap-6 lg:grid-cols-2">
            <section aria-label="Métodos de pago" className="panel-card space-y-4 p-5">
              <div className="flex items-center justify-between border-b border-line/70 pb-3">
                <h3 className="section-title flex items-center gap-2 text-base">
                  <PieChart size={16} className="text-brand" />
                  Métodos de pago
                </h3>
                <span className="text-xs text-muted">Período seleccionado</span>
              </div>
              <DonutChart
                items={metodosDonut}
                centerLabel="Ingresos"
                centerValue={soles(kpis.ingresos)}
                formatValue={soles}
                emptyText="No hay cobros registrados en este rango."
              />
            </section>

            {/* Ranking claro de planes en barras horizontales */}
            <section aria-label="Ingresos por Plan" className="panel-card space-y-4 p-5">
              <div className="flex items-center justify-between border-b border-line/70 pb-3">
                <h3 className="section-title flex items-center gap-2 text-base">
                  <Dumbbell size={16} className="text-brand" />
                  Ingresos por plan
                </h3>
                <span className="font-mono text-xs font-semibold text-brand tabular-nums">
                  {soles(desglosePlanes.reduce((s, p) => s + p.total, 0))}
                </span>
              </div>

              {desglosePlanes.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">
                  No hay cobros de membresías en este rango de fechas.
                </p>
              ) : (
                (() => {
                  const maxTotal = Math.max(...desglosePlanes.map((p) => p.total), 1);
                  return (
                    <ul className="space-y-3 text-xs">
                      {desglosePlanes.map((plan, idx) => {
                        const pct = Math.round((plan.total / maxTotal) * 100);
                        return (
                          <li key={plan.nombre} className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-semibold text-bone">
                                <span className="mr-1.5 font-mono text-[10px] text-brand">
                                  #{idx + 1}
                                </span>
                                {plan.nombre}
                              </span>
                              <span className="shrink-0 font-mono font-bold tabular-nums text-bone">
                                {soles(plan.total)}{' '}
                                <span className="font-sans text-[11px] font-normal text-muted">
                                  ({plan.cantidad} {plan.cantidad === 1 ? 'cobro' : 'cobros'})
                                </span>
                              </span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
                              <div
                                className="bar-fill h-full rounded-full bg-brand"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  );
                })()
              )}
            </section>
          </div>

          {/* 2.2 Ventas en mostrador (con ganancia estimada) */}
          <section aria-label="Ventas en mostrador" className="panel-card space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-3">
              <h3 className="section-title flex items-center gap-2 text-base">
                <ShoppingBag size={16} className="text-brand" />
                Ventas en mostrador
              </h3>
              <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                <span className="font-mono font-semibold text-bone">
                  Venta: {soles(totalMostrador)} ({unidadesMostrador} un.)
                </span>
                {totalMostrador > 0 && (
                  <span className="rounded bg-ok/10 px-2 py-0.5 font-mono font-semibold text-ok">
                    Ganancia est.: {soles(gananciaMostrador)}
                  </span>
                )}
              </div>
            </div>

            {desgloseProds.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted">
                No hay ventas registradas en mostrador en este rango.
              </p>
            ) : (
              (() => {
                const maxTotal = Math.max(...desgloseProds.map((p) => p.total), 1);
                return (
                  <ul className="grid gap-3 text-xs sm:grid-cols-2">
                    {desgloseProds.map((prod, idx) => {
                      const pct = Math.round((prod.total / maxTotal) * 100);
                      return (
                        <li key={prod.nombre} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-semibold text-bone">
                              <span className="mr-1.5 font-mono text-[10px] text-brand">
                                #{idx + 1}
                              </span>
                              {prod.nombre}
                            </span>
                            <span className="shrink-0 font-mono font-bold tabular-nums text-bone">
                              {soles(prod.total)}{' '}
                              <span className="font-sans text-[11px] font-normal text-muted">
                                ({prod.unidades} un.)
                              </span>
                            </span>
                          </div>
                          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
                            <div
                              className="bar-fill h-full rounded-full bg-ok"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                );
              })()
            )}
          </section>

          {/* 2.3 Asistencias por día y franjas horarias */}
          {gymId && <GymStatsSection gymId={gymId} seccion="asistencias" />}
        </>
      )}

      {/* 3. Gestión de precios y catálogo */}
      {gymId && pestana === 'catalogo' && (
        <section aria-label="Planes y productos" className="space-y-3">
          <h2 className="section-title text-lg">Planes y productos</h2>
          <CatalogManager
            gymId={gymId}
            planes={planes}
            productos={productos}
            onUpdated={async (msg) => {
              setAviso({ tipo: 'ok', texto: msg });
              await recargarCatalogos();
            }}
            onError={(msg) => setAviso({ tipo: 'error', texto: msg })}
          />
        </section>
      )}

      {/* 4. Personal y permisos + Limpieza de datos de prueba */}
      {perfil && pestana === 'personal' && (
        <StaffManager
          adminId={perfil.id}
          onSuccess={(texto) => setAviso({ tipo: 'ok', texto })}
          onError={(texto) => setAviso({ tipo: 'error', texto })}
          onResetComplete={async () => {
            setRecargaCalendario((n) => n + 1);
            await consultarPeriodo(desde, hasta);
            await recargarCatalogos();
          }}
        />
      )}
    </div>
  );
}
