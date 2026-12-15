'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Check,
  Dumbbell,
  GlassWater,
  Loader2,
  Minus,
  Plus,
  Search,
  ShoppingBag,
  Snowflake,
  Sun,
  Ticket,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { Portal } from '@/components/Portal';
import { registrarVenta } from '@/services/cajaService';
import { soles } from '@/lib/formato';
import type { ItemVentaInput, MetodoPago, PagoInput, Producto } from '@/types';

interface Props {
  productos: Producto[];
  onVentaCompletada: (mensaje: string) => void;
}

const METODOS: MetodoPago[] = ['Efectivo', 'Yape', 'Plin', 'Tarjeta'];

interface LineaPago {
  metodo: MetodoPago;
  monto: string;
}

interface ProductoVariante {
  id: string;
  productoOriginal: Producto;
  tipo: 'normal' | 'helada';
  nombreEtiqueta: string;
  precio: number;
  stock: number;
  es_servicio: boolean;
}

interface ProductoAgrupado {
  id: string;
  nombreBase: string;
  categoria: string;
  es_servicio: boolean;
  variantes: ProductoVariante[];
}

/**
 * Detecta si el producto es helado y extrae su nombre base para agruparlo.
 * Ej: "Agua Cielo (Helada)" -> "Agua Cielo", "Agua Loa (Chupón Helada)" -> "Agua Loa (Chupón)"
 */
function obtenerNombreBase(nombre: string): { base: string; esHelada: boolean } {
  const esHelada = /\bhelad[ao]s?\b/i.test(nombre);
  if (!esHelada) return { base: nombre.trim(), esHelada: false };

  let base = nombre
    .replace(/\s*\(\s*(.*?)\s+helad[ao]s?\s*\)/i, ' ($1)')
    .replace(/\s*\(\s*helad[ao]s?\s*\)/i, '')
    .replace(/\s*-\s*helad[ao]s?/i, '')
    .replace(/\s+helad[ao]s?/i, '')
    .trim();

  base = base.replace(/\s*\(\s*\)/g, '').trim();

  return { base, esHelada: true };
}

function iconoCategoria(categoria: string) {
  const c = categoria.toLowerCase();
  if (c.includes('bebida')) return <GlassWater size={14} className="text-cyan-400" strokeWidth={1.75} />;
  if (c.includes('suplemento')) return <Dumbbell size={14} className="text-amber-400" strokeWidth={1.75} />;
  if (c.includes('pase')) return <Ticket size={14} className="text-emerald-400" strokeWidth={1.75} />;
  return <UtensilsCrossed size={14} className="text-muted" strokeWidth={1.75} />;
}

export function PosPanel({ productos, onVentaCompletada }: Props) {
  const [carrito, setCarrito] = useState<Record<string, number>>({});
  const [cliente, setCliente] = useState('');
  const [lineas, setLineas] = useState<LineaPago[]>([{ metodo: 'Efectivo', monto: '' }]);
  const [modoMixto, setModoMixto] = useState(false);
  const [metodoRapido, setMetodoRapido] = useState<MetodoPago>('Efectivo');
  const [metodoEnviando, setMetodoEnviando] = useState<MetodoPago | 'modal' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const enviando = metodoEnviando !== null;

  // Filtros de categoría y búsqueda rápida
  const [categoriaActiva, setCategoriaActiva] = useState<string>('todos');
  const [busqueda, setBusqueda] = useState('');

  // Calculadora de vuelto para efectivo
  const [pagaCon, setPagaCon] = useState<string>('');
  const [modalTicketAbierto, setModalTicketAbierto] = useState(false);

  useEffect(() => {
    if (!modalTicketAbierto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalTicketAbierto(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalTicketAbierto]);

  // Agrupación inteligente de productos (combina versión al tiempo + helada en una sola ficha)
  const productosAgrupados = useMemo(() => {
    const mapa = new Map<string, ProductoAgrupado>();

    for (const prod of productos) {
      if (!prod.activo) continue;
      const { base, esHelada } = obtenerNombreBase(prod.nombre);
      const clave = `${prod.categoria.toLowerCase()}:::${base.toLowerCase()}`;

      let grupo = mapa.get(clave);
      if (!grupo) {
        grupo = {
          id: prod.id,
          nombreBase: base,
          categoria: prod.categoria,
          es_servicio: prod.es_servicio,
          variantes: [],
        };
        mapa.set(clave, grupo);
      }

      grupo.variantes.push({
        id: prod.id,
        productoOriginal: prod,
        tipo: esHelada ? 'helada' : 'normal',
        nombreEtiqueta: esHelada ? '❄️ Helada' : 'Al tiempo',
        precio: prod.precio,
        stock: prod.stock,
        es_servicio: prod.es_servicio,
      });
    }

    // Ordenar variantes: normal primero, luego helada
    for (const g of mapa.values()) {
      g.variantes.sort((a) => (a.tipo === 'normal' ? -1 : 1));
      const normal = g.variantes.find((v) => v.tipo === 'normal');
      if (normal) g.id = normal.id;
    }

    return Array.from(mapa.values());
  }, [productos]);

  // Lista de categorías únicas con contador de productos disponibles
  const categorias = useMemo(() => {
    const set = new Set<string>();
    productos.forEach((p) => {
      if (p.activo && p.categoria) set.add(p.categoria);
    });
    return Array.from(set);
  }, [productos]);

  // Productos filtrados por categoría y texto
  const productosFiltrados = useMemo(() => {
    return productosAgrupados.filter((p) => {
      const coincideCat = categoriaActiva === 'todos' || p.categoria.toLowerCase() === categoriaActiva.toLowerCase();
      const coincideTexto = busqueda.trim() === '' || p.nombreBase.toLowerCase().includes(busqueda.trim().toLowerCase());
      return coincideCat && coincideTexto;
    });
  }, [productosAgrupados, categoriaActiva, busqueda]);

  // Items en carrito referenciando el producto original de la base de datos
  const itemsSeleccionados = useMemo(() => {
    return productos
      .filter((p) => (carrito[p.id] ?? 0) > 0)
      .map((p) => {
        const { esHelada, base } = obtenerNombreBase(p.nombre);
        return {
          producto: p,
          nombreBase: base,
          esHelada,
          cantidad: carrito[p.id],
        };
      });
  }, [productos, carrito]);

  const total = useMemo(
    () => itemsSeleccionados.reduce((acc, it) => acc + it.producto.precio * it.cantidad, 0),
    [itemsSeleccionados]
  );

  const sumaMixto = useMemo(
    () => lineas.reduce((acc, l) => acc + (Number(l.monto) || 0), 0),
    [lineas]
  );

  const vueltoCalculado = useMemo(() => {
    const entregado = Number(pagaCon);
    if (Number.isNaN(entregado) || entregado < total) return null;
    return Math.round((entregado - total) * 100) / 100;
  }, [pagaCon, total]);

  const totalItems = useMemo(
    () => itemsSeleccionados.reduce((acc, i) => acc + i.cantidad, 0),
    [itemsSeleccionados]
  );

  const billetesSugeridos = useMemo(() => {
    if (total <= 0) return [];
    const denominaciones = [10, 20, 50, 100, 200].filter((b) => b >= total);
    if (denominaciones.length > 0) return denominaciones.slice(0, 3);
    const exacto = Math.round(total * 100) / 100;
    const sig50 = Math.ceil((total + 0.01) / 50) * 50;
    const sig100 = Math.ceil((total + 0.01) / 100) * 100;
    return Array.from(new Set([exacto, sig50, sig100])).slice(0, 3);
  }, [total]);

  function sumar(prod: Producto, delta: number) {
    setError(null);
    setCarrito((prev) => {
      const actual = prev[prod.id] ?? 0;
      const nuevo = Math.max(0, actual + delta);
      if (!prod.es_servicio && nuevo > prod.stock) return prev;
      if (nuevo === 0) {
        const copia = { ...prev };
        delete copia[prod.id];
        return copia;
      }
      return { ...prev, [prod.id]: nuevo };
    });
  }

  function agregarProducto(prod: Producto) {
    sumar(prod, 1);
  }

  function limpiarCarrito() {
    setCarrito({});
    setCliente('');
    setLineas([{ metodo: 'Efectivo', monto: '' }]);
    setModoMixto(false);
    setPagaCon('');
    setError(null);
    setModalTicketAbierto(false);
  }

  async function cobrar(metodoDirecto?: MetodoPago) {
    if (itemsSeleccionados.length === 0) return;
    setError(null);

    const items: ItemVentaInput[] = itemsSeleccionados.map((i) => ({
      producto_id: i.producto.id,
      cantidad: i.cantidad,
    }));

    const pagos: PagoInput[] = metodoDirecto
      ? [{ metodo: metodoDirecto, monto: Math.round(total * 100) / 100 }]
      : modoMixto
      ? lineas
          .filter((l) => Number(l.monto) > 0)
          .map((l) => ({ metodo: l.metodo, monto: Number(l.monto) }))
      : [{ metodo: metodoRapido, monto: Math.round(total * 100) / 100 }];

    if (!metodoDirecto && modoMixto && Math.round(sumaMixto * 100) !== Math.round(total * 100)) {
      setError(`La suma del pago mixto (${soles(sumaMixto)}) debe igualar el total (${soles(total)})`);
      return;
    }

    setMetodoEnviando(metodoDirecto ?? 'modal');
    try {
      await registrarVenta(items, pagos, {
        cliente: cliente.trim() ? cliente.trim() : undefined,
      });
      const resumenTexto = itemsSeleccionados
        .map((i) => `${i.cantidad}× ${i.producto.nombre}`)
        .join(', ');
      limpiarCarrito();
      onVentaCompletada(`Venta registrada: ${resumenTexto} (${soles(total)})`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo registrar la venta');
    } finally {
      setMetodoEnviando(null);
    }
  }

  return (
    <section
      aria-label="Mostrador de ventas"
      className={`space-y-4 ${itemsSeleccionados.length > 0 ? 'pb-32' : 'pb-4'}`}
    >
      {/* Barra superior unificada: categorías + buscador y ticket */}
      <div className="flex flex-col gap-3 border-b border-line/60 pb-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Categorías de productos">
          <button
            type="button"
            onClick={() => setCategoriaActiva('todos')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              categoriaActiva === 'todos'
                ? 'bg-bone text-ink shadow-xs'
                : 'bg-surface text-muted hover:bg-surface-2 hover:text-bone'
            }`}
          >
            <span>Todos</span>
            <span className="text-[10px] opacity-70">({productosAgrupados.length})</span>
          </button>
          {categorias.map((cat) => {
            const activo = categoriaActiva.toLowerCase() === cat.toLowerCase();
            const totalCat = productosAgrupados.filter(
              (p) => p.categoria.toLowerCase() === cat.toLowerCase()
            ).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoriaActiva(cat)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  activo
                    ? 'bg-bone text-ink shadow-xs'
                    : 'bg-surface text-muted hover:bg-surface-2 hover:text-bone'
                }`}
              >
                {iconoCategoria(cat)}
                <span>{cat}</span>
                <span className="text-[10px] opacity-70">({totalCat})</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {itemsSeleccionados.length > 0 && (
            <button
              type="button"
              onClick={() => setModalTicketAbierto(true)}
              className="btn btn-primary !min-h-8 !px-3 !text-xs tabular-nums"
            >
              <ShoppingBag size={14} strokeWidth={2} />
              Ticket ({totalItems}) · {soles(total)}
            </button>
          )}

          <div className="relative w-full sm:w-56">
            <Search size={14} className="absolute left-2.5 top-2.5 text-muted" />
            <input
              type="text"
              placeholder="Buscar producto..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="field !min-h-8 !pl-8 !pr-7 !text-xs !bg-surface"
            />
            {busqueda && (
              <button
                type="button"
                onClick={() => setBusqueda('')}
                className="absolute right-2 top-2 text-muted hover:text-bone"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Catálogo de productos */}
      <div>
        {productosFiltrados.length === 0 ? (
          <div className="panel-card px-4 py-10 text-center text-sm text-muted">
            No se encontraron productos que coincidan con la búsqueda.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {productosFiltrados.map((grupo) => {
              const tieneVariantes = grupo.variantes.length > 1;
              const cantTotal = grupo.variantes.reduce((sum, v) => sum + (carrito[v.id] ?? 0), 0);

              return (
                <div
                  key={grupo.nombreBase}
                  className={`panel-card relative flex flex-col justify-between gap-3 p-4 transition-colors ${
                    cantTotal > 0
                      ? '!border-brand/70 bg-surface-2/85 ring-1 ring-brand/25'
                      : 'hover:border-line hover:bg-surface-2/50'
                  }`}
                >
                  {/* Cabecera limpia de la tarjeta */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {categoriaActiva === 'todos' && (
                        <span className="mb-1 inline-flex items-center gap-1 rounded-md bg-surface-2/90 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-muted">
                          {iconoCategoria(grupo.categoria)}
                          {grupo.categoria}
                        </span>
                      )}
                      <h3 className="truncate text-base font-semibold leading-snug text-bone">
                        {grupo.nombreBase}
                      </h3>
                    </div>

                    {cantTotal > 0 && (
                      <span className="inline-flex items-center justify-center rounded-md bg-brand px-2 py-0.5 font-mono text-xs font-bold text-ink tabular-nums">
                        {cantTotal}×
                      </span>
                    )}
                  </div>

                  {/* Si tiene opción de Helada / Al tiempo */}
                  {tieneVariantes ? (
                    <div className="grid grid-cols-2 gap-2">
                      {grupo.variantes.map((v) => {
                        const cantVar = carrito[v.id] ?? 0;
                        const sinStock = !v.es_servicio && v.stock <= 0;
                        const esHelada = v.tipo === 'helada';

                        return (
                          <div key={v.id} className="relative">
                            <button
                              type="button"
                              disabled={sinStock}
                              onClick={() => agregarProducto(v.productoOriginal)}
                              className={`group flex w-full flex-col items-start rounded-lg px-3 py-2.5 text-left transition-all ${
                                cantVar > 0
                                  ? esHelada
                                    ? 'border border-cyan-400/80 bg-cyan-950/70 text-cyan-100'
                                    : 'border border-brand bg-brand/10 text-bone'
                                  : esHelada
                                  ? 'border border-cyan-900/50 bg-ink/50 text-bone hover:border-cyan-500/60 hover:bg-cyan-950/35'
                                  : 'border border-line/70 bg-ink/50 text-bone hover:border-bone/30 hover:bg-surface-2'
                              } disabled:cursor-not-allowed disabled:opacity-40`}
                            >
                              <div className="flex w-full items-center justify-between gap-1">
                                <span className="flex items-center gap-1 text-[11px] font-medium text-muted">
                                  {esHelada ? (
                                    <Snowflake size={12} className="shrink-0 text-cyan-400" strokeWidth={2} />
                                  ) : (
                                    <Sun size={12} className="shrink-0 text-amber-400" strokeWidth={2} />
                                  )}
                                  <span className={esHelada ? 'text-cyan-200' : 'text-bone/90'}>
                                    {esHelada ? 'Helada' : 'Al tiempo'}
                                  </span>
                                </span>
                                {cantVar > 0 && (
                                  <span className="rounded bg-brand px-1 font-mono text-[10px] font-bold text-ink">
                                    +{cantVar}
                                  </span>
                                )}
                              </div>

                              <span className="mt-1 font-mono text-base font-bold tabular-nums">
                                {soles(v.precio)}
                              </span>

                              <span className="mt-0.5 text-[10px] tabular-nums">
                                {sinStock ? (
                                  <span className="font-bold text-bad">Agotado</span>
                                ) : !v.es_servicio && v.stock <= 5 ? (
                                  <span className="font-semibold text-warn">Quedan {v.stock}</span>
                                ) : (
                                  <span className="text-muted">{v.stock} disp.</span>
                                )}
                              </span>
                            </button>
                            {cantVar > 0 && (
                              <button
                                type="button"
                                onClick={() => sumar(v.productoOriginal, -1)}
                                aria-label={`Quitar 1 ${v.productoOriginal.nombre}`}
                                title="Quitar 1"
                                className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-md transition-colors hover:border-bad hover:bg-bad/20 hover:text-bad"
                              >
                                <Minus size={11} strokeWidth={2.5} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    /* Producto sin variantes: diseño plano y directo con stepper si ya está en carrito */
                    (() => {
                      const v = grupo.variantes[0];
                      const cantVar = carrito[v.id] ?? 0;
                      const sinStock = !v.es_servicio && v.stock <= 0;

                      return (
                        <div className="flex w-full items-center justify-between gap-2 border-t border-line/60 pt-3">
                          <button
                            type="button"
                            disabled={sinStock}
                            onClick={() => agregarProducto(v.productoOriginal)}
                            className="flex-1 text-left transition-opacity disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <span className="block font-mono text-xl font-bold text-bone tabular-nums">
                              {soles(v.precio)}
                            </span>
                            <span className="mt-0.5 block text-[11px] tabular-nums">
                              {v.es_servicio ? (
                                <span className="text-emerald-400">Acceso inmediato</span>
                              ) : sinStock ? (
                                <span className="font-bold text-bad">Agotado</span>
                              ) : v.stock <= 5 ? (
                                <span className="font-semibold text-warn">Quedan {v.stock}</span>
                              ) : (
                                <span className="text-muted">{v.stock} disp.</span>
                              )}
                            </span>
                          </button>

                          {cantVar > 0 ? (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => sumar(v.productoOriginal, -1)}
                                aria-label={`Quitar 1 ${v.productoOriginal.nombre}`}
                                className="btn btn-secondary !min-h-9 !px-2.5 hover:!border-bad/60 hover:!text-bad"
                              >
                                <Minus size={14} strokeWidth={2.25} />
                              </button>
                              <button
                                type="button"
                                disabled={sinStock || (!v.es_servicio && cantVar >= v.stock)}
                                onClick={() => agregarProducto(v.productoOriginal)}
                                className="btn btn-primary !min-h-9 !px-3 text-xs font-bold"
                              >
                                <Plus size={14} strokeWidth={2.25} />
                                1
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={sinStock}
                              onClick={() => agregarProducto(v.productoOriginal)}
                              className="btn btn-secondary !min-h-9 !px-3.5 text-xs font-semibold hover:border-brand/60 hover:text-brand"
                            >
                              <Plus size={14} strokeWidth={2.25} />
                              Agregar
                            </button>
                          )}
                        </div>
                      );
                    })()
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Barra flotante siempre visible sin scrollear, alineada al área principal sin pisar la barra lateral */}
      {itemsSeleccionados.length > 0 && !modalTicketAbierto && (
        <Portal>
          <div className="pointer-events-none fixed bottom-20 left-3 right-3 z-30 transition-[left] duration-200 ease-out md:bottom-5 md:left-[calc(var(--sidebar-w,256px)+1.5rem)] md:right-6">
            <div
              role="region"
              aria-label="Cobro rápido de productos"
              className="pointer-events-auto mx-auto max-w-5xl rounded-2xl border-2 border-brand/75 bg-surface/95 px-4 py-3.5 shadow-[0_14px_40px_rgba(0,0,0,0.75)] backdrop-blur-md"
            >
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex min-w-0 items-center justify-between gap-3 lg:justify-start">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand font-mono text-sm font-bold text-ink tabular-nums">
                      {totalItems}
                    </span>
                    <div className="min-w-0">
                      {itemsSeleccionados.length === 1 ? (
                        <div className="flex items-center gap-2">
                          <p className="truncate text-sm font-semibold text-bone">
                            {itemsSeleccionados[0].cantidad}× {itemsSeleccionados[0].producto.nombre}
                          </p>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => sumar(itemsSeleccionados[0].producto, -1)}
                              className="btn btn-ghost !min-h-7 !px-1.5 hover:bg-bad/20 hover:text-bad"
                              aria-label="Quitar uno"
                            >
                              <Minus size={13} strokeWidth={2} />
                            </button>
                            <button
                              type="button"
                              onClick={() => sumar(itemsSeleccionados[0].producto, 1)}
                              className="btn btn-ghost !min-h-7 !px-1.5 hover:bg-brand/20 hover:text-brand"
                              aria-label="Sumar uno"
                            >
                              <Plus size={13} strokeWidth={2} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="truncate text-sm font-semibold text-bone">
                          {itemsSeleccionados
                            .map((it) => `${it.cantidad}× ${it.nombreBase}`)
                            .join(' · ')}
                        </p>
                      )}
                      <p className="font-mono text-xl font-bold text-bone tabular-nums">
                        {soles(total)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={limpiarCarrito}
                    title="Vaciar carrito"
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium text-muted transition-colors hover:bg-bad/15 hover:text-bad"
                  >
                    <Trash2 size={14} strokeWidth={1.75} />
                    <span className="hidden sm:inline">Vaciar</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {error && (
                    <p role="alert" className="w-full text-xs font-medium text-bad sm:w-auto sm:max-w-xs">
                      {error}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={enviando}
                    onClick={() => void cobrar('Efectivo')}
                    className="btn btn-enter !min-h-11 flex-1 !px-4 text-sm font-bold tabular-nums sm:flex-none"
                  >
                    {metodoEnviando === 'Efectivo' ? (
                      <Loader2 size={16} strokeWidth={2} className="animate-spin" />
                    ) : (
                      <Banknote size={16} strokeWidth={2} />
                    )}
                    Efectivo · {soles(total)}
                  </button>
                  <button
                    type="button"
                    disabled={enviando}
                    onClick={() => void cobrar('Yape')}
                    className="btn !min-h-11 flex-1 bg-purple-600 !px-4 text-sm font-bold text-white hover:bg-purple-500 tabular-nums sm:flex-none"
                  >
                    {metodoEnviando === 'Yape' ? (
                      <Loader2 size={16} strokeWidth={2} className="animate-spin" />
                    ) : (
                      <Check size={16} strokeWidth={2.25} />
                    )}
                    Yape · {soles(total)}
                  </button>
                  <button
                    type="button"
                    disabled={enviando}
                    onClick={() => void cobrar('Plin')}
                    className="btn !min-h-11 flex-1 bg-teal-600 !px-4 text-sm font-bold text-white hover:bg-teal-500 tabular-nums sm:flex-none"
                  >
                    {metodoEnviando === 'Plin' ? (
                      <Loader2 size={16} strokeWidth={2} className="animate-spin" />
                    ) : (
                      <Check size={16} strokeWidth={2.25} />
                    )}
                    Plin · {soles(total)}
                  </button>
                  <button
                    type="button"
                    disabled={enviando}
                    onClick={() => setModalTicketAbierto(true)}
                    className="btn btn-secondary !min-h-11 !px-3 text-xs"
                  >
                    Más opciones
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* Ventana flotante del Ticket de venta (se abre al agregar un producto) */}
      {modalTicketAbierto && itemsSeleccionados.length > 0 && (
        <Portal>
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setModalTicketAbierto(false);
            }}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-xs sm:items-center sm:p-4"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="pos-ticket-titulo"
              className="panel-card modal-animate max-h-[92vh] w-full max-w-md space-y-3.5 overflow-y-auto rounded-lg p-5 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-line/70 pb-3">
                <div className="flex min-w-0 items-center gap-2">
                  <ShoppingBag size={17} className="shrink-0 text-brand" strokeWidth={1.75} />
                  <h3 id="pos-ticket-titulo" className="whitespace-nowrap text-base font-semibold text-bone">
                    Ticket de venta
                  </h3>
                  <span className="shrink-0 whitespace-nowrap rounded-full bg-surface-2 px-2 py-0.5 font-mono text-[11px] font-medium text-muted tabular-nums">
                    {totalItems} {totalItems === 1 ? 'ítem' : 'ítems'}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={limpiarCarrito}
                    title="Vaciar ticket completo"
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-xs font-medium text-muted transition-colors hover:bg-bad/10 hover:text-bad"
                  >
                    <Trash2 size={13} strokeWidth={1.6} />
                    Vaciar
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalTicketAbierto(false)}
                    className="btn btn-ghost !min-h-8 !px-2 text-muted hover:text-bone"
                    aria-label="Cerrar ticket"
                    title="Seguir viendo productos"
                  >
                    <X size={16} strokeWidth={1.75} />
                  </button>
                </div>
              </div>

            {/* Lista de productos seleccionados */}
            <ul className="max-h-60 divide-y divide-line/70 overflow-y-auto pr-0.5">
              {itemsSeleccionados.map(({ producto, nombreBase, esHelada, cantidad }) => (
                <li key={producto.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate font-medium text-bone">{nombreBase}</p>
                      {esHelada ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-2xs border border-cyan-500/50 bg-cyan-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                          <Snowflake size={10} strokeWidth={2} /> Helada
                        </span>
                      ) : (
                        producto.categoria.toLowerCase().includes('bebida') && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-2xs border border-amber-500/40 bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
                            <Sun size={10} strokeWidth={2} /> Al tiempo
                          </span>
                        )
                      )}
                    </div>
                    <p className="mt-0.5 whitespace-nowrap text-xs text-muted tabular-nums">
                      {soles(producto.precio)} × {cantidad} ={' '}
                      <strong className="font-semibold text-bone">
                        {soles(producto.precio * cantidad)}
                      </strong>
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => sumar(producto, -1)}
                      className="btn btn-ghost !min-h-8 !px-2 hover:bg-bad/20 hover:text-bad"
                      aria-label={`Restar ${producto.nombre}`}
                    >
                      <Minus size={14} strokeWidth={1.75} />
                    </button>
                    <span className="w-7 text-center font-mono text-sm font-bold text-bone tabular-nums">
                      {cantidad}
                    </span>
                    <button
                      type="button"
                      onClick={() => sumar(producto, 1)}
                      className="btn btn-ghost !min-h-8 !px-2 hover:bg-brand/20 hover:text-brand"
                      aria-label={`Sumar ${producto.nombre}`}
                    >
                      <Plus size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            {/* Nombre de cliente opcional */}
            <div>
              <label htmlFor="pos-cliente" className="label text-xs">
                Cliente (Opcional)
              </label>
              <input
                id="pos-cliente"
                type="text"
                placeholder="Ej: Juan Pérez"
                value={cliente}
                onChange={(e) => setCliente(e.target.value)}
                className="field !min-h-9 !bg-surface-2"
              />
            </div>

            {/* Método de pago */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="label !mb-0 text-xs">Método de pago</span>
                <button
                  type="button"
                  onClick={() => {
                    setModoMixto((m) => !m);
                    setLineas([{ metodo: 'Efectivo', monto: total.toFixed(2) }]);
                  }}
                  className="whitespace-nowrap text-xs font-medium text-brand underline underline-offset-4 hover:text-bone"
                >
                  {modoMixto ? 'Cobrar con 1 método' : 'Dividir pago'}
                </button>
              </div>

              {!modoMixto ? (
                <div className="grid grid-cols-4 gap-1.5">
                  {METODOS.map((m) => {
                    const activo = metodoRapido === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setMetodoRapido(m);
                          if (m !== 'Efectivo') setPagaCon('');
                        }}
                        aria-pressed={activo}
                        className={`rounded-md py-2 text-xs font-semibold transition-all ${
                          activo
                            ? 'bg-bone text-ink shadow-xs ring-1 ring-bone'
                            : 'bg-surface-2 text-muted hover:bg-surface-2/80 hover:text-bone'
                        }`}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-2">
                  {lineas.map((l, idx) => (
                    <div key={idx} className="flex gap-2">
                      <select
                        aria-label={`Método ${idx + 1}`}
                        value={l.metodo}
                        onChange={(e) =>
                          setLineas((ls) =>
                            ls.map((item, i) =>
                              i === idx ? { ...item, metodo: e.target.value as MetodoPago } : item
                            )
                          )
                        }
                        className="field !min-h-9 !w-32 !bg-surface-2 text-xs"
                      >
                        {METODOS.map((m) => (
                          <option key={m}>{m}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.50"
                        min="0"
                        placeholder="0.00"
                        value={l.monto}
                        onChange={(e) =>
                          setLineas((ls) =>
                            ls.map((item, i) =>
                              i === idx ? { ...item, monto: e.target.value } : item
                            )
                          )
                        }
                        className="field !min-h-9 flex-1 !bg-surface-2 text-sm tabular-nums"
                      />
                    </div>
                  ))}
                  {lineas.length < METODOS.length && (
                    <button
                      type="button"
                      onClick={() => {
                        const rest = Math.max(0, total - sumaMixto);
                        setLineas((ls) => [
                          ...ls,
                          { metodo: 'Yape', monto: rest ? rest.toFixed(2) : '' },
                        ]);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-bone hover:underline"
                    >
                      <Plus size={12} strokeWidth={1.5} /> Añadir otro método
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Calculadora rápida de vuelto para Efectivo */}
            {metodoRapido === 'Efectivo' && !modoMixto && (
              <div className="space-y-2 rounded-md border border-line/50 bg-surface-2/80 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 text-muted">
                    <Banknote size={14} className="shrink-0 text-ok" />
                    Calculadora de vuelto
                  </span>
                  {vueltoCalculado !== null && (
                    <span className="whitespace-nowrap font-semibold text-ok tabular-nums">
                      Vuelto: {soles(vueltoCalculado)}
                    </span>
                  )}
                </div>

                <input
                  type="number"
                  inputMode="decimal"
                  placeholder="Monto entregado por el cliente (S/)"
                  value={pagaCon}
                  onChange={(e) => setPagaCon(e.target.value)}
                  className="field !min-h-8 !w-full !bg-surface !text-xs tabular-nums"
                />

                {billetesSugeridos.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <span className="shrink-0 text-[11px] text-muted">Atajos:</span>
                    <div className="flex flex-1 gap-1.5">
                      {billetesSugeridos.map((billete) => (
                        <button
                          key={billete}
                          type="button"
                          onClick={() => setPagaCon(String(billete))}
                          className="flex-1 whitespace-nowrap rounded bg-surface px-2 py-1 font-mono text-[11px] font-semibold text-bone tabular-nums transition-colors hover:bg-brand hover:text-ink"
                        >
                          {billete === Math.round(total * 100) / 100 && total > 200
                            ? 'Exacto'
                            : `S/ ${billete}`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {error && (
              <p role="alert" className="border-l-2 border-bad bg-bad/10 px-3 py-2 text-xs text-bad">
                {error}
              </p>
            )}

            {/* Barra de total y botón de cobro de ancho completo */}
            <div className="space-y-3 border-t border-line/70 pt-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="whitespace-nowrap text-xs font-medium text-muted">
                  Total a cobrar
                </span>
                <p className="whitespace-nowrap font-mono text-2xl font-bold text-bone tabular-nums">
                  {soles(total)}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[auto_1fr]">
                <button
                  type="button"
                  onClick={() => setModalTicketAbierto(false)}
                  className="btn btn-secondary !min-h-11 whitespace-nowrap text-xs"
                >
                  <Plus size={15} strokeWidth={1.75} />
                  Seguir agregando
                </button>
                <button
                  type="button"
                  disabled={enviando}
                  onClick={() => void cobrar()}
                  className="btn btn-primary !min-h-11 w-full whitespace-nowrap font-bold tabular-nums"
                >
                  {enviando ? (
                    <Loader2 size={16} strokeWidth={1.75} className="animate-spin" />
                  ) : (
                    <Check size={16} strokeWidth={2.25} />
                  )}
                  <span>Cobrar {soles(total)}</span>
                </button>
              </div>
            </div>
          </div>
          </div>
        </Portal>
      )}
    </section>
  );
}
