'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  Ban,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock,
  Download,
  Edit3,
  Loader2,
  MessageCircle,
  RefreshCw,
  Upload,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { Portal } from '@/components/Portal';
import { SearchBar } from '@/components/SearchBar';
import { MemberFormModal } from '@/components/MemberFormModal';
import { EditMembershipModal } from '@/components/EditMembershipModal';
import { QuickPaymentModal, type ModoCobro } from '@/components/QuickPaymentModal';
import { WeeklyAttendanceCalendar } from '@/components/WeeklyAttendanceCalendar';
import { ToastBanner } from '@/components/ToastBanner';
import {
  anularMembresia,
  buscarSocios,
  darDeBajaSocio,
  listarSociosEstado,
  membresiasDeSocio,
  obtenerResumenPadron,
  obtenerSocioEstadoPorId,
  resumenHistorialParaBaja,
  type FiltroEstadoSocio,
  type ResumenBajaSocio,
  type ResumenPadronSocios,
} from '@/services/sociosService';
import { ultimasAsistencias } from '@/services/asistenciasService';
import { turnoAbierto } from '@/services/cajaService';
import {
  estadoDatosSocio,
  formatearFechaDMY,
  formatearNombreSocio,
  hoyLima,
  soles,
} from '@/lib/formato';
import type { Asistencia, MembresiaEstado, Semaforo, SocioEstado } from '@/types';

// Se carga solo al abrir "Importar Excel" (arrastra la librería xlsx, que es pesada).
const ImportSociosModal = dynamic(
  () => import('@/components/ImportSociosModal').then((m) => m.ImportSociosModal),
  { ssr: false }
);

const BADGE_SEMAFORO: Record<Semaforo, { cls: string; txt: string }> = {
  VERDE: { cls: 'bg-ok/15 text-ok ring-1 ring-ok/30', txt: 'Activo' },
  AMBAR: { cls: 'bg-warn/15 text-warn ring-1 ring-warn/30', txt: 'Por vencer' },
  ROJO: { cls: 'bg-bad/15 text-bad ring-1 ring-bad/30', txt: 'Vencido' },
};

const ETIQUETA_FILTRO: Record<FiltroEstadoSocio, string> = {
  todos: 'Todos',
  activos: 'Activos',
  por_vencer: 'Por vencer (≤3d)',
  vencidos: 'Vencidos',
  morosos: 'Con saldo',
};

export default function SociosPage() {
  const { perfil } = useAuth();
  const gymId = perfil?.gym_id;
  const esAdmin = perfil?.rol === 'admin';

  const [socios, setSocios] = useState<SocioEstado[]>([]);
  const [resumenPadron, setResumenPadron] = useState<ResumenPadronSocios | null>(null);
  const [pagina, setPagina] = useState(0);
  const [termino, setTermino] = useState('');
  const [searchReset, setSearchReset] = useState(0);
  const [filtro, setFiltro] = useState<FiltroEstadoSocio>('todos');
  const [cargando, setCargando] = useState(true);
  const [exportando, setExportando] = useState(false);
  const [hayTurno, setHayTurno] = useState(false);

  const [seleccionado, setSeleccionado] = useState<SocioEstado | null>(null);
  const [historial, setHistorial] = useState<MembresiaEstado[]>([]);
  const [asistenciasSocio, setAsistenciasSocio] = useState<Asistencia[]>([]);
  const [cargandoHistorial, setCargandoHistorial] = useState(false);

  // Modales
  const [modalSocio, setModalSocio] = useState<'nuevo' | 'editar' | null>(null);
  const [modoCobro, setModoCobro] = useState<ModoCobro | null>(null);
  const [membresiaEditar, setMembresiaEditar] = useState<{
    id: string;
    inicial: MembresiaEstado | null;
  } | null>(null);
  const [modalImportar, setModalImportar] = useState(false);

  // Acción sobre una membresía (anular — solo admin)
  const [anulandoId, setAnulandoId] = useState<string | null>(null);
  const [motivoAnular, setMotivoAnular] = useState('');
  const [procesandoAccion, setProcesandoAccion] = useState(false);
  const [verTodoHistorial, setVerTodoHistorial] = useState(false);
  const [tabDetalle, setTabDetalle] = useState<'asistencia' | 'membresias'>('asistencia');

  // Acción híbrida para dar de baja / eliminar socio (staff)
  const [socioBaja, setSocioBaja] = useState<SocioEstado | null>(null);
  const [resumenBaja, setResumenBaja] = useState<ResumenBajaSocio | null>(null);
  const [cargandoResumenBaja, setCargandoResumenBaja] = useState(false);
  const [procesandoBaja, setProcesandoBaja] = useState(false);

  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null);

  // Evita que una respuesta lenta (vieja) pise a una más reciente al escribir rápido.
  const ultimaCarga = useRef(0);
  const detalleRef = useRef<HTMLElement | null>(null);

  /**
   * Carga la lista. El resumen del padrón (descarga TODAS las filas) solo se
   * recalcula cuando los datos cambiaron (cobro, edición, importación),
   * no en cada búsqueda, filtro o cambio de página.
   */
  const cargarListado = useCallback(
    async (term: string, pag: number, fil: FiltroEstadoSocio, conResumen = false) => {
      if (!gymId) return;
      const id = ++ultimaCarga.current;
      setCargando(true);
      try {
        const listaPromesa =
          term.length >= 2 ? buscarSocios(gymId, term, fil) : listarSociosEstado(gymId, pag, fil);
        if (conResumen) {
          // El resumen no bloquea la lista: se actualiza cuando llegue.
          void obtenerResumenPadron(gymId)
            .then((res) => {
              if (res) setResumenPadron(res);
            })
            .catch(() => null);
        }
        const lista = await listaPromesa;
        if (id !== ultimaCarga.current) return;
        setSocios(lista);
      } catch (e) {
        if (id !== ultimaCarga.current) return;
        setAviso({
          tipo: 'error',
          texto: e instanceof Error ? e.message : 'Error al cargar socios',
        });
      } finally {
        if (id === ultimaCarga.current) setCargando(false);
      }
    },
    [gymId]
  );

  useEffect(() => {
    if (!gymId) return;
    let cancelado = false;
    Promise.all([
      listarSociosEstado(gymId, 0, 'todos'),
      turnoAbierto(gymId),
      obtenerResumenPadron(gymId).catch(() => null),
    ])
      .then(([lista, t, res]) => {
        if (cancelado) return;
        setSocios(lista);
        setHayTurno(t !== null);
        if (res) setResumenPadron(res);
      })
      .catch((e: unknown) => {
        if (!cancelado) {
          setAviso({
            tipo: 'error',
            texto: e instanceof Error ? e.message : 'Error al cargar socios',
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

  const cargarFicha = useCallback(async (socio: SocioEstado) => {
    setSeleccionado(socio);
    setAnulandoId(null);
    setVerTodoHistorial(false);
    setTabDetalle('asistencia');
    setCargandoHistorial(true);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      requestAnimationFrame(() => {
        detalleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    try {
      const [mems, asis] = await Promise.all([
        membresiasDeSocio(socio.socio_id),
        ultimasAsistencias(socio.socio_id),
      ]);
      setHistorial(mems);
      setAsistenciasSocio(asis);
    } catch (e) {
      setAviso({
        tipo: 'error',
        texto: e instanceof Error ? e.message : 'Error al cargar membresías',
      });
    } finally {
      setCargandoHistorial(false);
    }
  }, []);

  const handleSearch = useCallback(
    (t: string) => {
      setTermino(t);
      setPagina(0);
      void cargarListado(t, 0, filtro);
    },
    [cargarListado, filtro]
  );

  function cambiarFiltro(nuevo: FiltroEstadoSocio) {
    setFiltro(nuevo);
    setTermino('');
    setPagina(0);
    setSearchReset((k) => k + 1);
    void cargarListado('', 0, nuevo);
  }

  async function refrescarSeleccionado(dniBuscar: string) {
    if (!gymId) return;
    const [[actualizado]] = await Promise.all([
      buscarSocios(gymId, dniBuscar, 'todos'),
      cargarListado(termino, pagina, filtro, true),
    ]);
    if (actualizado) {
      await cargarFicha(actualizado);
    }
  }

  async function handleAnularMembresia(membresiaId: string) {
    if (motivoAnular.trim().length < 4) return;
    setProcesandoAccion(true);
    setAviso(null);
    try {
      await anularMembresia(membresiaId, motivoAnular.trim());
      setAnulandoId(null);
      setMotivoAnular('');
      setAviso({ tipo: 'ok', texto: 'Membresía y sus cobros asociados fueron anulados' });
      if (seleccionado) await refrescarSeleccionado(seleccionado.dni);
    } catch (e) {
      setAviso({
        tipo: 'error',
        texto: e instanceof Error ? e.message : 'No se pudo anular la membresía',
      });
    } finally {
      setProcesandoAccion(false);
    }
  }

  async function abrirModalBaja(socio: SocioEstado) {
    setSocioBaja(socio);
    setResumenBaja(null);
    setCargandoResumenBaja(true);
    try {
      const resumen = await resumenHistorialParaBaja(socio.socio_id);
      setResumenBaja(resumen);
    } catch {
      // Si falla el conteo previo, se asume el flujo conservador (archivo o confirmación directa)
      setResumenBaja(null);
    } finally {
      setCargandoResumenBaja(false);
    }
  }

  async function handleConfirmarBaja() {
    if (!socioBaja) return;
    const objetivo = socioBaja;
    setProcesandoBaja(true);
    setAviso(null);
    try {
      const res = await darDeBajaSocio(objetivo.socio_id, objetivo.dni);
      setSocioBaja(null);
      setResumenBaja(null);
      setSeleccionado(null);
      setHistorial([]);
      setAsistenciasSocio([]);
      setAnulandoId(null);
      await cargarListado(termino, pagina, filtro, true);
      const nombre = formatearNombreSocio(objetivo);
      setAviso({
        tipo: 'ok',
        texto: res.eliminado
          ? `Socio "${nombre}" eliminado permanentemente (no tenía historial).`
          : `Socio "${nombre}" dado de baja y ocultado del padrón. Su historial en caja se mantiene intacto.`,
      });
    } catch (e) {
      setAviso({
        tipo: 'error',
        texto: e instanceof Error ? e.message : 'No se pudo dar de baja al socio',
      });
    } finally {
      setProcesandoBaja(false);
    }
  }

  /** Exporta el padrón en el formato exacto de Excel del gimnasio:
   *  [Nombres, DNI, Celular, Plan, Pagado, Deuda, Inicio de la Membresía, Fin de Membresía, Días Restantes]
   */
  async function exportarExcelSocios() {
    if (!gymId) return;
    setExportando(true);
    setAviso(null);
    try {
      const XLSX = await import('xlsx');
      const todos: SocioEstado[] = [];
      let pag = 0;
      while (pag < 20) {
        const lote = await listarSociosEstado(gymId, pag, 'todos');
        todos.push(...lote);
        if (lote.length < 20) break;
        pag += 1;
      }

      if (todos.length === 0) {
        setAviso({ tipo: 'error', texto: 'No hay socios registrados para exportar' });
        return;
      }

      const filas = todos.map((s) => ({
        Nombres: formatearNombreSocio(s),
        DNI: s.dni,
        Celular: s.telefono ?? '—',
        'Plan Elegido': s.plan ?? 'Sin membresía',
        Deuda: Number(s.saldo_pendiente) || 0,
        'Inicio de la Membresía': formatearFechaDMY(s.fecha_inicio),
        'Fin de Membresía': formatearFechaDMY(s.fecha_fin),
        'Días Restantes': s.dias_restantes ?? 0,
        Estado:
          s.semaforo === 'VERDE'
            ? 'Activo'
            : s.semaforo === 'AMBAR'
            ? 'Por vencer / Deuda'
            : 'Vencido',
      }));

      const hoja = XLSX.utils.json_to_sheet(filas);
      hoja['!cols'] = [
        { wch: 28 },
        { wch: 12 },
        { wch: 14 },
        { wch: 22 },
        { wch: 10 },
        { wch: 18 },
        { wch: 16 },
        { wch: 14 },
        { wch: 16 },
      ];
      const libro = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(libro, hoja, 'Socios');
      XLSX.writeFile(libro, `Zentra_Fitness_Socios_${hoyLima()}.xlsx`);
      setAviso({
        tipo: 'ok',
        texto: `Padrón de socios exportado a Excel (${filas.length} inscritos)`,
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

  const hayMasDeUnaPagina = termino.length < 2 && (pagina > 0 || socios.length === 20);
  const totalPadron = Math.max(1, resumenPadron?.total ?? 1);
  const pctActivos = resumenPadron ? Math.round((resumenPadron.activos / totalPadron) * 100) : 0;
  const pctPorVencer = resumenPadron ? Math.round((resumenPadron.porVencer / totalPadron) * 100) : 0;
  const pctVencidos = resumenPadron ? Math.max(0, 100 - pctActivos - pctPorVencer) : 0;
  const datosPendientes = seleccionado ? estadoDatosSocio(seleccionado) : null;
  const membresiaActualHistorial = seleccionado?.membresia_id
    ? historial.find((m) => m.membresia_id === seleccionado.membresia_id) ?? null
    : null;
  const badgeActual = seleccionado ? BADGE_SEMAFORO[seleccionado.semaforo] : null;
  const hoyActual = hoyLima();
  const diasAtraso =
    seleccionado && seleccionado.saldo_pendiente > 0 && seleccionado.fecha_inicio
      ? Math.max(
          0,
          Math.floor(
            (new Date(hoyActual).getTime() - new Date(seleccionado.fecha_inicio).getTime()) /
              (1000 * 60 * 60 * 24)
          )
        )
      : 0;
  const ultimaAsis = asistenciasSocio.length > 0 ? asistenciasSocio[0].fecha : null;
  const fechaRefAsis = ultimaAsis ?? seleccionado?.fecha_inicio ?? null;
  const diasSinVenir =
    seleccionado && seleccionado.semaforo !== 'ROJO' && fechaRefAsis
      ? Math.max(
          0,
          Math.floor(
            (new Date(hoyActual).getTime() - new Date(fechaRefAsis).getTime()) /
              (1000 * 60 * 60 * 24)
          )
        )
      : 0;
  const estaInactivo = Boolean(seleccionado && seleccionado.semaforo !== 'ROJO' && diasSinVenir >= 7);

  return (
    <div className="panel-fade-in flex flex-col gap-3 lg:h-[calc(100vh-3.75rem)] lg:overflow-hidden">
      {/* Cabecera compacta */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-line/70 pb-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-widest text-muted">
            Padrón de socios y membresías
          </p>
          <h1 className="font-display text-3xl tracking-wide sm:text-4xl">SOCIOS</h1>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <button
            type="button"
            onClick={() => setModalImportar(true)}
            className="btn btn-ghost flex-1 !min-h-9 !px-3 text-xs sm:flex-initial"
          >
            <Upload size={14} strokeWidth={1.75} />
            Importar Excel
          </button>
          <button
            type="button"
            disabled={exportando}
            onClick={exportarExcelSocios}
            className="btn btn-ghost flex-1 !min-h-9 !px-3 text-xs sm:flex-initial"
          >
            {exportando ? (
              <Loader2 size={14} strokeWidth={1.75} className="animate-spin" />
            ) : (
              <Download size={14} strokeWidth={1.75} />
            )}
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={() => setModalSocio('nuevo')}
            className="btn btn-primary w-full !min-h-9 !px-3.5 text-xs sm:w-auto sm:text-sm"
          >
            <UserPlus size={15} strokeWidth={1.75} />
            Nuevo socio
          </button>
        </div>
      </div>

      {/* Cinta compacta de KPIs interactivos + barra integrada */}
      {resumenPadron && (
        <div className="shrink-0 space-y-1.5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <button
              type="button"
              onClick={() => cambiarFiltro('todos')}
              className={`panel-card panel-card-interactive flex items-center justify-between px-3 py-2 text-left ${
                filtro === 'todos' ? '!border-brand ring-1 ring-brand/30' : ''
              }`}
            >
              <div>
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted">
                  Total
                </span>
                <span className="text-[11px] text-muted">Padrón</span>
              </div>
              <p className="font-mono text-xl font-bold text-bone tabular-nums">
                {resumenPadron.total}
              </p>
            </button>

            <button
              type="button"
              onClick={() => cambiarFiltro('activos')}
              className={`panel-card panel-card-interactive flex items-center justify-between px-3 py-2 text-left ${
                filtro === 'activos' ? '!border-ok ring-1 ring-ok/30' : ''
              }`}
            >
              <div>
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-ok">
                  <span className="h-1.5 w-1.5 rounded-full bg-ok" /> Activos
                </span>
                <span className="text-[11px] text-muted">{pctActivos}% del total</span>
              </div>
              <p className="font-mono text-xl font-bold text-ok tabular-nums">
                {resumenPadron.activos}
              </p>
            </button>

            <button
              type="button"
              onClick={() => cambiarFiltro('por_vencer')}
              className={`panel-card panel-card-interactive flex items-center justify-between px-3 py-2 text-left ${
                filtro === 'por_vencer' ? '!border-warn ring-1 ring-warn/30' : ''
              }`}
            >
              <div>
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-warn">
                  <span className="h-1.5 w-1.5 rounded-full bg-warn" /> Por vencer
                </span>
                <span className="text-[11px] text-muted">≤ 3 días</span>
              </div>
              <p className="font-mono text-xl font-bold text-warn tabular-nums">
                {resumenPadron.porVencer}
              </p>
            </button>

            <button
              type="button"
              onClick={() => cambiarFiltro('vencidos')}
              className={`panel-card panel-card-interactive flex items-center justify-between px-3 py-2 text-left ${
                filtro === 'vencidos' ? '!border-bad ring-1 ring-bad/30' : ''
              }`}
            >
              <div>
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-bad">
                  <span className="h-1.5 w-1.5 rounded-full bg-bad" /> Vencidos
                </span>
                <span className="text-[11px] text-muted">{pctVencidos}% padrón</span>
              </div>
              <p className="font-mono text-xl font-bold text-bad tabular-nums">
                {resumenPadron.vencidos}
              </p>
            </button>

            <button
              type="button"
              onClick={() => cambiarFiltro('morosos')}
              className={`panel-card panel-card-interactive col-span-2 flex items-center justify-between px-3 py-2 text-left sm:col-span-1 ${
                filtro === 'morosos' ? '!border-bad ring-1 ring-bad/40' : ''
              }`}
            >
              <div>
                <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-bad">
                  <span className="h-1.5 w-1.5 rounded-full bg-bad" /> Deudas ({resumenPadron.morosos})
                </span>
                <span className="text-[11px] text-muted">Por cobrar</span>
              </div>
              <p className="font-mono text-base font-bold text-bad tabular-nums">
                {soles(resumenPadron.deudaTotal)}
              </p>
            </button>
          </div>

          <div
            className="flex h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
            title={`Activos ${pctActivos}% · Por vencer ${pctPorVencer}% · Vencidos ${pctVencidos}%`}
          >
            {pctActivos > 0 && (
              <div className="bar-fill h-full bg-ok" style={{ width: `${pctActivos}%` }} />
            )}
            {pctPorVencer > 0 && (
              <div className="bar-fill h-full bg-warn" style={{ width: `${pctPorVencer}%` }} />
            )}
            {pctVencidos > 0 && (
              <div className="bar-fill h-full bg-bad" style={{ width: `${pctVencidos}%` }} />
            )}
          </div>
        </div>
      )}

      {/* Buscador + indicador único del filtro activo */}
      <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:max-w-md">
          <SearchBar
            key={searchReset}
            onSearch={handleSearch}
            buscando={cargando}
            placeholder="Buscar por DNI, nombre o apellido"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {filtro !== 'todos' ? (
            <>
              <span className="rounded-md border border-brand/40 bg-brand/10 px-2.5 py-1 font-medium text-brand">
                Filtro: {ETIQUETA_FILTRO[filtro]}
              </span>
              <button
                type="button"
                onClick={() => cambiarFiltro('todos')}
                className="btn btn-ghost !min-h-8 !px-2.5 text-xs"
              >
                <X size={13} strokeWidth={1.75} />
                Ver todos
              </button>
            </>
          ) : (
            <span className="hidden sm:inline">Toca una tarjeta de arriba para filtrar el listado</span>
          )}
        </div>
      </div>

      <ToastBanner aviso={aviso} onClose={() => setAviso(null)} />

      {/* Grilla fija en escritorio: Listado a la izquierda + Ficha del socio a la derecha */}
      <div className="grid min-h-0 flex-1 items-stretch gap-4 lg:grid-cols-[1.15fr_1fr]">
        {/* Columna izquierda: Tabla de socios */}
        <section aria-label="Listado de socios" className="flex min-h-0 flex-col gap-2">
          <div className="panel-card max-h-[460px] flex-1 min-h-0 overflow-auto lg:max-h-none">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 border-b border-line bg-surface-2 text-xs font-semibold uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-3.5 py-2.5 sm:px-4">Socio</th>
                  <th className="hidden px-3 py-2.5 sm:table-cell">DNI</th>
                  <th className="px-3 py-2.5">Plan / Vence</th>
                  <th className="px-3.5 py-2.5 text-right sm:px-4">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {socios.length === 0 && !cargando ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-12 text-center text-muted">
                      No hay socios con ese criterio.
                    </td>
                  </tr>
                ) : (
                  socios.map((s) => {
                    const activo = seleccionado?.socio_id === s.socio_id;
                    const badge = BADGE_SEMAFORO[s.semaforo];
                    const ini = `${s.nombres?.[0] ?? ''}${s.apellidos?.[0] ?? ''}`.toUpperCase();
                    return (
                      <tr
                        key={s.socio_id}
                        onClick={() => void cargarFicha(s)}
                        className={`cursor-pointer transition-colors ${
                          activo
                            ? 'bg-brand/10 shadow-[inset_3px_0_0_0_#facc15]'
                            : 'hover:bg-surface-2/60'
                        }`}
                      >
                        <td className="px-3.5 py-2.5 sm:px-4">
                          <div className="flex items-center gap-2.5 sm:gap-3">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded font-display text-xs font-bold tracking-wider ring-1 ${
                                activo
                                  ? 'bg-brand text-ink ring-brand'
                                  : 'bg-surface-2 text-bone ring-line'
                              }`}
                            >
                              {ini || 'S'}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-bone">
                                {formatearNombreSocio(s)}
                              </p>
                              <p className="mt-0.5 font-mono text-[11px] text-muted sm:hidden">
                                DNI {s.dni}
                              </p>
                              {s.saldo_pendiente > 0 && (
                                <span className="mt-0.5 inline-block rounded bg-bad/20 px-1.5 py-0.2 font-mono text-[10px] font-bold text-bad tabular-nums">
                                  Debe {soles(s.saldo_pendiente)}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="hidden px-3 py-2.5 font-mono text-xs text-muted sm:table-cell">
                          {s.dni}
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          {s.plan ? (
                            <div>
                              <span className="font-medium text-bone">{s.plan}</span>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                                <span className="font-semibold text-bone">
                                  Vence {formatearFechaDMY(s.fecha_fin)}
                                </span>
                                {s.dias_restantes !== null && (
                                  <span
                                    className={`rounded px-1 py-0.2 text-[10px] font-semibold ${
                                      s.dias_restantes < 0
                                        ? 'bg-bad/15 text-bad'
                                        : s.dias_restantes <= 3
                                        ? 'bg-warn/15 text-warn'
                                        : 'bg-surface-2 text-muted'
                                    }`}
                                  >
                                    {s.dias_restantes}d
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="text-muted">Sin membresía</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right sm:px-4">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${badge.cls}`}
                          >
                            {badge.txt}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {hayMasDeUnaPagina && (
            <div className="flex items-center justify-between rounded-md border border-line bg-surface px-4 py-2">
              <span className="font-mono text-xs text-muted">Página {pagina + 1}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={pagina === 0 || cargando}
                  onClick={() => {
                    const p = Math.max(0, pagina - 1);
                    setPagina(p);
                    void cargarListado('', p, filtro);
                  }}
                  className="btn btn-ghost !min-h-8 !px-3 text-xs"
                >
                  <ChevronLeft size={14} strokeWidth={1.75} /> Anterior
                </button>
                <button
                  type="button"
                  disabled={socios.length < 20 || cargando}
                  onClick={() => {
                    const p = pagina + 1;
                    setPagina(p);
                    void cargarListado('', p, filtro);
                  }}
                  className="btn btn-ghost !min-h-8 !px-3 text-xs"
                >
                  Siguiente <ChevronRight size={14} strokeWidth={1.75} />
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Columna derecha: EmptyState (solo desktop) o Ficha ordenada */}
        <section
          ref={detalleRef}
          aria-label="Detalle del socio"
          className={`panel-card flex min-h-0 flex-col overflow-hidden p-4 ${
            !seleccionado ? 'hidden lg:flex' : ''
          }`}
        >
          {!seleccionado ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
              <Users size={32} strokeWidth={1.5} className="text-muted" />
              <p className="mt-3 text-sm font-medium text-bone">Ningún socio seleccionado</p>
              <p className="mt-1 max-w-xs text-xs text-muted">
                Elige un socio de la tabla para ver su ficha, editar su plan/fechas o revisar
                asistencias y membresías.
              </p>
              <button
                type="button"
                onClick={() => setModalSocio('nuevo')}
                className="btn btn-primary mt-5"
              >
                <UserPlus size={16} strokeWidth={1.5} />
                Registrar nuevo socio
              </button>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
                {/* Bloque superior fijo: Identidad + Acciones + Plan actual editable sin scroll */}
                <div className="shrink-0 space-y-2.5 border-b border-line/70 pb-3">
                  {/* 1. Identidad + estado */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate font-display text-xl tracking-wide text-bone">
                          {formatearNombreSocio(seleccionado)}
                        </h2>
                        <span
                          className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${badgeActual?.cls ?? ''}`}
                        >
                          {badgeActual?.txt ?? ''}
                        </span>
                      </div>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                        <span>
                          DNI <strong className="font-mono font-medium text-bone">{seleccionado.dni}</strong>
                        </span>
                        {seleccionado.telefono ? (
                          <span>
                            Tel{' '}
                            <strong className="font-mono font-medium tabular-nums text-bone">
                              {seleccionado.telefono}
                            </strong>
                          </span>
                        ) : (
                          <span className="text-warn/90">Sin teléfono</span>
                        )}
                      </p>
                    </div>
                  </div>

                  {/* 2. Barra única de acciones del socio */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setModoCobro('renovar')}
                      className="btn btn-primary !min-h-8 !px-3 text-xs"
                    >
                      <RefreshCw size={14} strokeWidth={1.75} />
                      {seleccionado.membresia_id ? 'Renovar' : 'Asignar plan'}
                    </button>

                    {seleccionado.saldo_pendiente > 0 && (
                      <button
                        type="button"
                        onClick={() => setModoCobro('abonar')}
                        className="btn btn-secondary !min-h-8 !px-2.5 !border-warn/55 !bg-warn/15 !text-warn hover:!bg-warn/25 text-xs font-semibold tabular-nums"
                      >
                        <CircleDollarSign size={14} strokeWidth={1.75} />
                        Cobrar {soles(seleccionado.saldo_pendiente)}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setModalSocio('editar')}
                      className={`btn !min-h-8 !px-2.5 text-xs ${
                        datosPendientes?.incompleto
                          ? '!border !border-warn/70 !bg-warn/15 !text-warn font-semibold hover:!bg-warn/25'
                          : 'btn-secondary !border-sky-400/40 !bg-sky-500/12 !text-sky-300 hover:!bg-sky-500/20'
                      }`}
                    >
                      <Edit3 size={13} strokeWidth={1.75} />
                      {datosPendientes?.incompleto
                        ? 'Completar datos'
                        : datosPendientes?.sinTelefono
                        ? 'Agregar teléfono'
                        : 'Editar datos'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void abrirModalBaja(seleccionado)}
                      className="btn btn-secondary ml-auto !min-h-8 !px-2.5 !border-bad/35 !bg-bad/10 !text-bad hover:!bg-bad/20 text-xs"
                      title="Eliminar si no tiene historial o dar de baja del padrón"
                    >
                      <UserX size={13} strokeWidth={1.75} />
                      Dar de baja
                    </button>
                  </div>

                  {/* 3. Tarjeta de membresía actual + acceso directo a Editar plan / fechas */}
                  {seleccionado.membresia_id && seleccionado.fecha_inicio && seleccionado.fecha_fin ? (
                    <div
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${
                        seleccionado.semaforo === 'ROJO'
                          ? 'border-bad/45 bg-bad/10'
                          : seleccionado.semaforo === 'AMBAR'
                          ? 'border-warn/45 bg-warn/10'
                          : 'border-ok/35 bg-ok/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-bone">
                            {seleccionado.plan ?? 'Plan vigente'}
                          </span>
                          {seleccionado.dias_restantes !== null && (
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                                seleccionado.semaforo === 'ROJO'
                                  ? 'bg-bad/20 text-bad'
                                  : seleccionado.semaforo === 'AMBAR'
                                  ? 'bg-warn/20 text-warn'
                                  : 'bg-ok/20 text-ok'
                              }`}
                            >
                              {seleccionado.dias_restantes < 0
                                ? `Venció hace ${Math.abs(seleccionado.dias_restantes)}d`
                                : `Quedan ${seleccionado.dias_restantes}d`}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-xs text-muted tabular-nums">
                          Inicio{' '}
                          <strong className="font-medium text-bone">
                            {formatearFechaDMY(seleccionado.fecha_inicio)}
                          </strong>{' '}
                          → Vence{' '}
                          <strong className="font-medium text-bone">
                            {formatearFechaDMY(seleccionado.fecha_fin)}
                          </strong>
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setMembresiaEditar({
                            id: seleccionado.membresia_id!,
                            inicial: membresiaActualHistorial,
                          })
                        }
                        className="btn btn-secondary shrink-0 !min-h-8 !px-2.5 text-xs hover:!border-brand/60 hover:!text-brand"
                      >
                        <Edit3 size={13} strokeWidth={1.75} />
                        Editar plan / fechas
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between rounded-lg border border-line/80 bg-surface-2/60 px-3 py-2 text-xs text-muted">
                      <span>Sin membresía registrada actualmente.</span>
                      <button
                        type="button"
                        onClick={() => setModoCobro('renovar')}
                        className="font-semibold text-brand hover:underline"
                      >
                        Asignar plan →
                      </button>
                    </div>
                  )}

                  {/* 4. Alertas compactas en 1 línea */}
                  {(datosPendientes?.incompleto ||
                    seleccionado.saldo_pendiente > 0 ||
                    estaInactivo) && (
                    <div className="space-y-1.5">
                      {datosPendientes?.incompleto && (
                        <div className="flex items-center justify-between gap-2 rounded-md border-l-4 border-warn bg-warn/10 px-2.5 py-1.5 text-xs">
                          <span className="flex min-w-0 items-center gap-1.5 truncate text-bone">
                            <AlertTriangle size={13} strokeWidth={2} className="shrink-0 text-warn" />
                            <span className="truncate">
                              Falta:{' '}
                              {[
                                datosPendientes.dniProvisional ? 'DNI real' : null,
                                datosPendientes.nombrePendiente ? 'nombre/apellido' : null,
                                datosPendientes.sinTelefono ? 'teléfono' : null,
                              ]
                                .filter(Boolean)
                                .join(', ')}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setModalSocio('editar')}
                            className="shrink-0 font-semibold text-warn hover:underline"
                          >
                            Completar
                          </button>
                        </div>
                      )}

                      {seleccionado.saldo_pendiente > 0 && (
                        <div className="flex items-center justify-between gap-2 rounded-md border-l-4 border-bad bg-bad/10 px-2.5 py-1.5 text-xs">
                          <span className="flex min-w-0 items-center gap-1.5 truncate text-bone">
                            <AlertTriangle size={13} strokeWidth={2} className="shrink-0 text-bad" />
                            <span className="truncate">
                              Debe <strong className="text-bad">{soles(seleccionado.saldo_pendiente)}</strong>
                              {diasAtraso > 0 ? ` · hace ${diasAtraso}d` : ''}
                            </span>
                          </span>
                          {seleccionado.telefono && (
                            <a
                              href={`https://wa.me/51${seleccionado.telefono.replace(/\D/g, '')}?text=${encodeURIComponent(
                                `Hola ${seleccionado.nombres}, te saludamos de Zentra Fitness. Te recordamos cordialmente que mantienes un saldo pendiente de ${soles(
                                  seleccionado.saldo_pendiente
                                )} de tu membresía. Puedes cancelarlo en tu próximo ingreso o vía Yape/Plin. ¡Muchas gracias!`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 font-semibold text-ok hover:underline"
                            >
                              <MessageCircle size={13} />
                              WhatsApp
                            </a>
                          )}
                        </div>
                      )}

                      {estaInactivo && (
                        <div className="flex items-center justify-between gap-2 rounded-md border-l-4 border-warn bg-warn/10 px-2.5 py-1.5 text-xs">
                          <span className="flex min-w-0 items-center gap-1.5 truncate text-bone">
                            <Clock size={13} strokeWidth={2} className="shrink-0 text-warn" />
                            <span className="truncate">
                              Sin venir {diasSinVenir}d (
                              {ultimaAsis
                                ? `última: ${formatearFechaDMY(ultimaAsis)}`
                                : `inicio: ${formatearFechaDMY(seleccionado.fecha_inicio)}`}
                              )
                            </span>
                          </span>
                          {seleccionado.telefono && (
                            <a
                              href={`https://wa.me/51${seleccionado.telefono.replace(/\D/g, '')}?text=${encodeURIComponent(
                                `¡Hola ${seleccionado.nombres}! Te extrañamos en Zentra Fitness 💪 Notamos que llevas ${diasSinVenir} días sin venir a entrenar. Recuerda que tu membresía ${
                                  seleccionado.plan ? `(${seleccionado.plan})` : ''
                                } sigue activa y la constancia es la clave para tus resultados. ¿Tienes algún horario disponible esta semana para retomar? ¡Te esperamos en la sala!`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 font-semibold text-ok hover:underline"
                            >
                              <MessageCircle size={13} />
                              WhatsApp
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Sub-pestañas para mantener el panel limpio y sin scroll largo */}
                <div className="flex shrink-0 items-center gap-1 border-b border-line/70 pt-2">
                  <button
                    type="button"
                    onClick={() => setTabDetalle('asistencia')}
                    className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                      tabDetalle === 'asistencia'
                        ? 'border-brand text-brand'
                        : 'border-transparent text-muted hover:text-bone'
                    }`}
                  >
                    <CalendarDays size={14} strokeWidth={1.75} />
                    Asistencia semanal
                  </button>
                  <button
                    type="button"
                    onClick={() => setTabDetalle('membresias')}
                    className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
                      tabDetalle === 'membresias'
                        ? 'border-brand text-brand'
                        : 'border-transparent text-muted hover:text-bone'
                    }`}
                  >
                    <RefreshCw size={13} strokeWidth={1.75} />
                    Membresías{historial.length > 0 ? ` (${historial.length})` : ''}
                  </button>
                </div>

                {/* Contenido desplazable de la pestaña activa */}
                <div className="min-h-0 flex-1 overflow-y-auto pt-3 pr-0.5">
                  {tabDetalle === 'asistencia' ? (
                    <WeeklyAttendanceCalendar
                      asistencias={asistenciasSocio}
                      planNombre={seleccionado.plan}
                    />
                  ) : (
                    <div className="space-y-2.5">
                      {historial.length > 3 && (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => setVerTodoHistorial((v) => !v)}
                            className="text-xs font-medium text-brand hover:underline"
                          >
                            {verTodoHistorial ? 'Ver recientes' : `Ver todas (${historial.length})`}
                          </button>
                        </div>
                      )}

                      {cargandoHistorial ? (
                        <div className="py-6 text-muted">
                          <Loader2 className="animate-spin" strokeWidth={1.5} />
                        </div>
                      ) : historial.length === 0 ? (
                        <p className="rounded-md bg-surface-2 p-4 text-xs text-muted">
                          Este socio aún no tiene membresías registradas.
                        </p>
                      ) : (
                        <ul className="space-y-2.5">
                          {(verTodoHistorial ? historial : historial.slice(0, 3)).map((m) => {
                            const anulada = m.estado === 'ANULADO';
                            const esVigenteActual =
                              !anulada && m.membresia_id === seleccionado.membresia_id;
                            const esVencidaActual = esVigenteActual && m.dias_restantes < 0;
                            return (
                              <li
                                key={m.membresia_id}
                                className={`rounded-md bg-surface-2 p-3 text-sm ${
                                  anulada
                                    ? 'opacity-50 line-through'
                                    : esVigenteActual
                                    ? 'ring-1 ring-line'
                                    : 'opacity-80'
                                }`}
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className="font-semibold text-bone">{m.plan}</span>
                                    {anulada ? (
                                      <span className="rounded bg-surface px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted ring-1 ring-line">
                                        Anulada
                                      </span>
                                    ) : esVigenteActual ? (
                                      <span
                                        className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1 ${
                                          esVencidaActual
                                            ? 'bg-bad/15 text-bad ring-bad/30'
                                            : 'bg-ok/15 text-ok ring-ok/30'
                                        }`}
                                      >
                                        {esVencidaActual ? 'Vencida' : 'Vigente'}
                                      </span>
                                    ) : (
                                      <span className="rounded bg-surface px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted ring-1 ring-line">
                                        Anterior
                                      </span>
                                    )}
                                  </div>
                                  <span className="font-mono text-xs font-semibold text-bone tabular-nums">
                                    {formatearFechaDMY(m.fecha_inicio)} → {formatearFechaDMY(m.fecha_fin)}
                                  </span>
                                </div>

                                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted tabular-nums">
                                  <span>
                                    Total:{' '}
                                    <strong className="font-medium text-bone">
                                      {soles(m.precio_total)}
                                    </strong>
                                  </span>
                                  <span>
                                    Pagado:{' '}
                                    <strong className="font-medium text-ok">
                                      {soles(m.monto_pagado)}
                                    </strong>
                                  </span>
                                  {m.saldo_pendiente > 0 && (
                                    <span className="font-semibold text-warn">
                                      Deuda: {soles(m.saldo_pendiente)}
                                    </span>
                                  )}
                                </div>

                                {!anulada && (
                                  <div className="mt-2.5 flex flex-wrap items-center gap-4 border-t border-line/60 pt-2">
                                    {anulandoId !== m.membresia_id && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setMembresiaEditar({ id: m.membresia_id, inicial: m })
                                        }
                                        className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-brand"
                                      >
                                        <Edit3 size={13} strokeWidth={1.5} />
                                        Editar plan / fechas
                                      </button>
                                    )}

                                    {esAdmin &&
                                      (anulandoId === m.membresia_id ? (
                                        <div className="flex items-center gap-1.5">
                                          <input
                                            type="text"
                                            placeholder="Motivo (mín. 4 caracteres)"
                                            value={motivoAnular}
                                            onChange={(e) => setMotivoAnular(e.target.value)}
                                            className="field !min-h-8 !w-44 !px-2.5 text-xs"
                                          />
                                          <button
                                            type="button"
                                            disabled={
                                              procesandoAccion || motivoAnular.trim().length < 4
                                            }
                                            onClick={() => handleAnularMembresia(m.membresia_id)}
                                            className="btn btn-secondary !min-h-8 !px-2.5"
                                          >
                                            <Check size={14} strokeWidth={1.5} />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setAnulandoId(null)}
                                            className="btn btn-ghost !min-h-8 !px-2"
                                          >
                                            <X size={14} strokeWidth={1.5} />
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setAnulandoId(m.membresia_id);
                                            setMotivoAnular('');
                                          }}
                                          className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-bad"
                                        >
                                          <Ban size={13} strokeWidth={1.5} />
                                          Anular membresía
                                        </button>
                                      ))}
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </div>
          )}
        </section>
      </div>

      {/* Modal Crear / Editar Socio */}
      {modalSocio && gymId && perfil && (
        <MemberFormModal
          gymId={gymId}
          userId={perfil.id}
          hayTurno={hayTurno}
          socioEditar={modalSocio === 'editar' ? seleccionado : null}
          onClose={() => setModalSocio(null)}
          onSaved={async (dniGuardado, esNuevo, resultado) => {
            const socioEditado = seleccionado;
            setModalSocio(null);
            setAviso({
              tipo: 'ok',
              texto:
                resultado?.mensaje ??
                (esNuevo ? 'Socio registrado correctamente.' : 'Datos del socio actualizados.'),
            });
            if (!esNuevo && socioEditado) {
              // Editar datos personales no cambia membresías, pagos ni asistencias:
              // basta traer esa única fila y parchearla (1 consulta en vez de ~6).
              try {
                const fresco = await obtenerSocioEstadoPorId(socioEditado.socio_id);
                if (fresco) {
                  setSeleccionado(fresco);
                  setSocios((lista) =>
                    lista.map((s) => (s.socio_id === fresco.socio_id ? fresco : s))
                  );
                }
              } catch {
                await refrescarSeleccionado(dniGuardado);
              }
              return;
            }
            await refrescarSeleccionado(dniGuardado);
          }}
        />
      )}

      {/* Modal Cobrar / Renovar Membresía */}
      {modoCobro && seleccionado && gymId && (
        <QuickPaymentModal
          modo={modoCobro}
          socio={seleccionado}
          gymId={gymId}
          hayTurno={hayTurno}
          onClose={() => setModoCobro(null)}
          onDone={async (msg) => {
            setModoCobro(null);
            setAviso({ tipo: 'ok', texto: msg });
            await refrescarSeleccionado(seleccionado.dni);
          }}
        />
      )}

      {/* Modal Editar Membresía */}
      {membresiaEditar && seleccionado && gymId && (
        <EditMembershipModal
          gymId={gymId}
          socioNombre={formatearNombreSocio(seleccionado)}
          membresiaId={membresiaEditar.id}
          membresiaInicial={membresiaEditar.inicial}
          onClose={() => setMembresiaEditar(null)}
          onSaved={async (msg) => {
            setMembresiaEditar(null);
            setAviso({ tipo: 'ok', texto: msg });
            await refrescarSeleccionado(seleccionado.dni);
          }}
        />
      )}

      {/* Modal Importar Excel de Socios Antiguos */}
      {modalImportar && gymId && (
        <ImportSociosModal
          gymId={gymId}
          onClose={() => setModalImportar(false)}
          onDone={async (msg) => {
            setModalImportar(false);
            setAviso({ tipo: 'ok', texto: msg });
            setTermino('');
            setPagina(0);
            setSearchReset((k) => k + 1);
            await cargarListado('', 0, filtro, true);
          }}
        />
      )}

      {/* Modal Confirmar Baja / Eliminación de Socio */}
      {socioBaja && (
        <Portal>
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          >
            <div className="panel-card modal-animate max-h-[90vh] w-full max-w-md overflow-y-auto p-6 shadow-xl">
              <div className="flex items-center justify-between gap-2 border-b border-line/60 pb-3">
                <div className="flex items-center gap-2 text-bad">
                  <UserX size={18} strokeWidth={1.75} />
                  <h3 className="text-base font-bold text-bone">Dar de baja a socio</h3>
                </div>
                <button
                  type="button"
                  disabled={procesandoBaja}
                  onClick={() => setSocioBaja(null)}
                  className="text-muted hover:text-bone disabled:opacity-40"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="mt-4 space-y-3 text-xs">
                <div className="rounded-md bg-surface-2 px-3.5 py-2.5">
                  <p className="text-sm font-semibold text-bone">
                    {formatearNombreSocio(socioBaja)}
                  </p>
                  <p className="mt-0.5 font-mono text-muted">DNI: {socioBaja.dni}</p>
                </div>

                {cargandoResumenBaja ? (
                  <div className="flex items-center gap-2 rounded-md border border-line/70 bg-surface-2/50 p-3 text-muted">
                    <Loader2 size={14} className="animate-spin text-brand" />
                    <span>Verificando si el socio tiene historial en el sistema...</span>
                  </div>
                ) : resumenBaja && !resumenBaja.tieneHistorial ? (
                  <div className="rounded-md border border-bad/40 bg-bad/10 p-3 text-bone leading-relaxed">
                    <p className="font-semibold text-bad">Eliminación definitiva</p>
                    <p className="mt-1 text-muted">
                      Este socio <strong className="text-bone">no tiene historial</strong>{' '}
                      (sin membresías, asistencias ni pagos). Se eliminará por completo y su DNI
                      quedará libre de inmediato.
                    </p>
                  </div>
                ) : (
                  <div className="rounded-md border border-warn/40 bg-warn/10 p-3 text-bone leading-relaxed">
                    <p className="font-semibold text-warn">Archivo / Baja del padrón</p>
                    <p className="mt-1 text-muted">
                      Este socio ya tiene registros históricos
                      {resumenBaja &&
                        (() => {
                          const partes: string[] = [];
                          if (resumenBaja.membresias > 0) {
                            partes.push(
                              `${resumenBaja.membresias} membresía${resumenBaja.membresias === 1 ? '' : 's'}`
                            );
                          }
                          if (resumenBaja.asistencias > 0) {
                            partes.push(
                              `${resumenBaja.asistencias} asistencia${resumenBaja.asistencias === 1 ? '' : 's'}`
                            );
                          }
                          if (resumenBaja.ventas > 0) {
                            partes.push(
                              `${resumenBaja.ventas} compra${resumenBaja.ventas === 1 ? '' : 's'}`
                            );
                          }
                          if (resumenBaja.movimientos > 0 && resumenBaja.membresias === 0 && resumenBaja.ventas === 0) {
                            partes.push(
                              `${resumenBaja.movimientos} movimiento${resumenBaja.movimientos === 1 ? '' : 's'} de caja`
                            );
                          }
                          return partes.length > 0 ? ` (${partes.join(', ')})` : '';
                        })()}
                      . Se <strong className="text-bone">ocultará de Socios, Recepción y métricas</strong>,
                      pero sus pagos anteriores seguirán intactos en caja y su DNI quedará libre
                      por si regresa más adelante.
                    </p>
                  </div>
                )}

                {(socioBaja.saldo_pendiente > 0 ||
                  (socioBaja.dias_restantes !== null && socioBaja.dias_restantes >= 0)) && (
                  <div className="flex items-start gap-2 rounded-md border border-bad/35 bg-bad/10 p-3 text-xs text-bad">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                    <div>
                      {socioBaja.dias_restantes !== null && socioBaja.dias_restantes >= 0 && (
                        <p>
                          Tiene plan vigente ({socioBaja.plan}, le quedan{' '}
                          <strong>{socioBaja.dias_restantes} días</strong>).
                        </p>
                      )}
                      {socioBaja.saldo_pendiente > 0 && (
                        <p className="mt-0.5">
                          Registra una deuda pendiente de{' '}
                          <strong>{soles(socioBaja.saldo_pendiente)}</strong>.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-5 flex justify-end gap-2 border-t border-line/60 pt-4">
                <button
                  type="button"
                  disabled={procesandoBaja}
                  onClick={() => setSocioBaja(null)}
                  className="btn btn-ghost !min-h-9 !text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={cargandoResumenBaja || procesandoBaja}
                  onClick={() => void handleConfirmarBaja()}
                  className="btn btn-primary !min-h-9 !bg-bad !text-white hover:!bg-bad/90 !text-xs"
                >
                  {procesandoBaja && <Loader2 size={14} className="animate-spin" />}
                  {resumenBaja && !resumenBaja.tieneHistorial
                    ? 'Confirmar eliminación'
                    : 'Confirmar baja'}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
