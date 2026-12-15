'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Shield,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { Portal } from '@/components/Portal';
import { supabase } from '@/lib/supabase';
import type { Rol } from '@/types';

interface TrabajadorItem {
  id: string;
  gym_id: string;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  created_at?: string;
}

interface Props {
  adminId: string;
  onSuccess: (mensaje: string) => void;
  onError: (mensaje: string) => void;
  onResetComplete?: () => Promise<void>;
}

async function obtenerToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? '';
}

async function consultarPersonalApi(): Promise<TrabajadorItem[]> {
  const token = await obtenerToken();
  if (!token) return [];
  const res = await fetch('/api/admin/personal', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error ?? 'No se pudo cargar la lista de personal');
  }
  return Array.isArray(data.personal) ? data.personal : [];
}

export function StaffManager({ adminId, onSuccess, onError, onResetComplete }: Props) {
  const [personal, setPersonal] = useState<TrabajadorItem[]>([]);
  const [cargando, setCargando] = useState(true);

  // Modal de creación de nuevo trabajador
  const [modalNuevo, setModalNuevo] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [mostrarMantenimiento, setMostrarMantenimiento] = useState(false);
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rol, setRol] = useState<Rol>('recepcionista');
  const [guardando, setGuardando] = useState(false);

  // Modal para cambiar contraseña / rol de un trabajador existente
  const [editando, setEditando] = useState<TrabajadorItem | null>(null);
  const [editNombre, setEditNombre] = useState('');
  const [editRol, setEditRol] = useState<Rol>('recepcionista');
  const [editActivo, setEditActivo] = useState(true);
  const [editPassword, setEditPassword] = useState('');

  // Modal de confirmación para eliminar un acceso
  const [eliminando, setEliminando] = useState<TrabajadorItem | null>(null);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);
  const [puedeDesactivar, setPuedeDesactivar] = useState(false);

  // Modal de confirmación para limpiar datos de prueba
  const [modalReset, setModalReset] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [limpiando, setLimpiando] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (modalReset && !limpiando) setModalReset(false);
      else if (eliminando && !guardando) setEliminando(null);
      else if (editando) setEditando(null);
      else if (modalNuevo) setModalNuevo(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalReset, limpiando, eliminando, guardando, editando, modalNuevo]);

  const cargarPersonal = useCallback(async () => {
    try {
      const lista = await consultarPersonalApi();
      setPersonal(lista);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Error de red al consultar las cuentas de personal');
    } finally {
      setCargando(false);
    }
  }, [onError]);

  useEffect(() => {
    let cancelado = false;
    consultarPersonalApi()
      .then((lista) => {
        if (!cancelado) setPersonal(lista);
      })
      .catch((err: unknown) => {
        if (!cancelado) {
          onError(
            err instanceof Error ? err.message : 'Error de red al consultar las cuentas de personal'
          );
        }
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function crearTrabajador(e: FormEvent) {
    e.preventDefault();
    setGuardando(true);
    try {
      const token = await obtenerToken();
      const res = await fetch('/api/admin/personal', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ nombre, email, password, rol }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error ?? 'No se pudo crear la cuenta de personal');
        return;
      }
      onSuccess(
        `Usuario "${nombre}" (${rol === 'recepcionista' ? 'Recepción' : 'Administrador'}) creado y listo para ingresar.`
      );
      setModalNuevo(false);
      setNombre('');
      setEmail('');
      setPassword('');
      setRol('recepcionista');
      await cargarPersonal();
    } catch {
      onError('Error de red al crear trabajador');
    } finally {
      setGuardando(false);
    }
  }

  function abrirEdicion(t: TrabajadorItem) {
    setEditando(t);
    setEditNombre(t.nombre);
    setEditRol(t.rol);
    setEditActivo(t.activo);
    setEditPassword('');
  }

  async function guardarEdicion(e: FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setGuardando(true);
    try {
      const token = await obtenerToken();
      const res = await fetch('/api/admin/personal', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: editando.id,
          nombre: editNombre,
          rol: editRol,
          activo: editActivo,
          password: editPassword.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.error ?? 'No se pudo actualizar el trabajador');
        return;
      }
      onSuccess(`Datos de "${editNombre}" actualizados.`);
      setEditando(null);
      await cargarPersonal();
    } catch {
      onError('Error de red al actualizar trabajador');
    } finally {
      setGuardando(false);
    }
  }

  function abrirConfirmacionEliminar(t: TrabajadorItem) {
    setEliminando(t);
    setErrorEliminar(null);
    setPuedeDesactivar(false);
  }

  async function toggleActivoRapido(t: TrabajadorItem) {
    if (t.id === adminId) return;
    setTogglingId(t.id);
    try {
      const token = await obtenerToken();
      const res = await fetch('/api/admin/personal', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: t.id, activo: !t.activo }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        onError(data.error ?? 'No se pudo cambiar el estado');
        return;
      }
      onSuccess(
        `Cuenta de "${t.nombre}" ${!t.activo ? 'activada' : 'desactivada'} correctamente.`
      );
      await cargarPersonal();
    } catch {
      onError('Error de red al cambiar el estado del trabajador');
    } finally {
      setTogglingId(null);
    }
  }

  async function confirmarEliminacion() {
    if (!eliminando) return;
    setGuardando(true);
    setErrorEliminar(null);
    setPuedeDesactivar(false);
    try {
      const token = await obtenerToken();
      const res = await fetch('/api/admin/personal', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: eliminando.id }),
      });
      const data = (await res.json()) as { error?: string; tieneHistorial?: boolean };
      if (!res.ok) {
        setErrorEliminar(data.error ?? 'No se pudo eliminar la cuenta');
        setPuedeDesactivar(Boolean(data.tieneHistorial && eliminando.activo));
        return;
      }
      const { nombre: nombreBorrado, email: correoBorrado } = eliminando;
      setEliminando(null);
      onSuccess(`Acceso de "${nombreBorrado}" (${correoBorrado}) eliminado.`);
      await cargarPersonal();
    } catch {
      setErrorEliminar('Error de red al intentar eliminar el acceso');
    } finally {
      setGuardando(false);
    }
  }

  async function desactivarEnLugarDeEliminar() {
    if (!eliminando) return;
    setGuardando(true);
    setErrorEliminar(null);
    try {
      const token = await obtenerToken();
      const res = await fetch('/api/admin/personal', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ id: eliminando.id, activo: false }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorEliminar(data.error ?? 'No se pudo desactivar la cuenta');
        return;
      }
      const nombreInactivo = eliminando.nombre;
      setEliminando(null);
      onSuccess(`Acceso de "${nombreInactivo}" desactivado (Inactivo).`);
      await cargarPersonal();
    } catch {
      setErrorEliminar('Error de red al desactivar la cuenta');
    } finally {
      setGuardando(false);
    }
  }

  async function ejecutarLimpiezaPruebas(e: FormEvent) {
    e.preventDefault();
    if (confirmText.trim().toUpperCase() !== 'LIMPIAR') return;
    setLimpiando(true);
    try {
      const { error } = await supabase.rpc('reiniciar_datos_operativos');
      if (error) {
        onError(
          error.message.includes('reiniciar_datos_operativos')
            ? 'Primero ejecuta una vez el script 04_limpiar_pruebas.sql en Supabase SQL Editor.'
            : error.message
        );
        return;
      }
      setModalReset(false);
      setConfirmText('');
      onSuccess(
        'Datos de prueba limpiados (socios, asistencias, membresías, ventas y turnos de caja reiniciados).'
      );
      await onResetComplete?.();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'No se pudo reiniciar los datos');
    } finally {
      setLimpiando(false);
    }
  }

  return (
    <div className="space-y-8">
      {/* Bloque 1: Gestión de personal y roles */}
      <section aria-label="Personal y accesos" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="section-title text-lg">Equipo y accesos</h2>
            <p className="mt-0.5 text-xs text-muted">
              El rol <strong className="font-medium text-bone">Recepción</strong> accede únicamente a
              Recepción, Caja y ventas, Socios y Prospectos.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setModalNuevo(true)}
            className="btn btn-secondary !min-h-9 !px-3.5 text-xs"
          >
            <Plus size={14} strokeWidth={1.5} />
            Nuevo usuario
          </button>
        </div>

        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-line bg-surface-2 text-xs font-medium text-muted">
              <tr>
                <th className="px-4 py-2.5">Nombre</th>
                <th className="px-4 py-2.5">Correo de acceso</th>
                <th className="px-4 py-2.5">Rol y alcance</th>
                <th className="px-4 py-2.5">Estado</th>
                <th className="px-4 py-2.5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {cargando ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-muted">
                    <Loader2 size={16} strokeWidth={1.5} className="mx-auto animate-spin" />
                  </td>
                </tr>
              ) : personal.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-muted">
                    No se encontraron usuarios de personal.
                  </td>
                </tr>
              ) : (
                personal.map((t) => {
                  const esYo = t.id === adminId;
                  return (
                    <tr key={t.id}>
                      <td className="px-4 py-3 font-medium text-bone">
                        {t.nombre}
                        {esYo && (
                          <span className="ml-2 rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] font-normal text-muted">
                            Tú
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-muted">{t.email}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-bone">
                          <Shield size={13} strokeWidth={1.5} className="text-muted" />
                          {t.rol === 'admin'
                            ? 'Administrador (Acceso completo)'
                            : 'Recepción (Recepción, Caja y Socios)'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {esYo ? (
                          <span className="inline-block rounded-md bg-ok/15 px-2 py-0.5 text-xs font-semibold text-ok">
                            Activo
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={togglingId === t.id}
                            onClick={() => void toggleActivoRapido(t)}
                            title={t.activo ? 'Clic para desactivar acceso' : 'Clic para activar acceso'}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                              t.activo
                                ? 'bg-ok/15 text-ok hover:bg-ok/25'
                                : 'bg-bad/15 text-bad hover:bg-bad/25'
                            } disabled:opacity-50`}
                          >
                            {togglingId === t.id && <Loader2 size={11} className="animate-spin" />}
                            {t.activo ? 'Activo' : 'Inactivo'}
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => abrirEdicion(t)}
                            className="btn btn-ghost !min-h-8 !px-2.5 text-xs"
                          >
                            <KeyRound size={13} strokeWidth={1.5} />
                            Editar / Clave
                          </button>
                          {!esYo && (
                            <button
                              type="button"
                              onClick={() => abrirConfirmacionEliminar(t)}
                              className="btn btn-ghost !min-h-8 !px-2 text-xs text-muted hover:!border-bad/40 hover:!bg-bad/15 hover:!text-bad"
                              aria-label={`Eliminar acceso de ${t.nombre}`}
                              title="Eliminar acceso"
                            >
                              <Trash2 size={14} strokeWidth={1.5} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bloque 2: Mantenimiento avanzado colapsable */}
      <section aria-label="Mantenimiento de datos" className="panel-card px-5 py-4">
        <button
          type="button"
          onClick={() => setMostrarMantenimiento((v) => !v)}
          className="flex w-full items-center justify-between text-left text-xs font-semibold uppercase tracking-wider text-muted hover:text-bone"
        >
          <span>Mantenimiento avanzado (datos de prueba)</span>
          <ChevronDown
            size={15}
            className={`transition-transform ${mostrarMantenimiento ? 'rotate-180' : ''}`}
          />
        </button>

        {mostrarMantenimiento && (
          <div className="mt-4 flex flex-col items-start justify-between gap-4 border-t border-line/70 pt-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="section-title text-base">Reiniciar datos de prueba</h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
                Limpia todos los socios registrados de prueba, membresías, asistencias, ventas y
                cierra/elimina los turnos de caja abiertos. Conserva intactos tus planes, productos y
                cuentas de personal.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setConfirmText('');
                setModalReset(true);
              }}
              className="btn btn-secondary shrink-0 !min-h-9 !px-3.5 text-xs"
            >
              <RotateCcw size={14} strokeWidth={1.5} />
              Limpiar registros de prueba
            </button>
          </div>
        )}
      </section>

      {/* Modal: Crear nuevo trabajador */}
      {modalNuevo && (
        <Portal>
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setModalNuevo(false);
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Registrar nuevo personal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4 backdrop-blur-xs"
          >
            <div className="panel-card modal-animate max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
            <div className="flex items-center justify-between border-b border-line/70 pb-3">
              <h3 className="section-title flex items-center gap-2 text-lg">
                <UserPlus size={18} strokeWidth={1.5} className="text-muted" />
                Nuevo personal
              </h3>
              <button
                type="button"
                onClick={() => setModalNuevo(false)}
                className="btn btn-ghost !min-h-8 !px-2"
                aria-label="Cerrar"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>

            <form onSubmit={crearTrabajador} className="mt-5 space-y-4">
              <div>
                <label htmlFor="staff-nombre" className="label">
                  Nombre y apellido *
                </label>
                <input
                  id="staff-nombre"
                  type="text"
                  required
                  placeholder="Ej: Lucía Gómez (Turno Mañana)"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  className="field !bg-surface-2"
                />
              </div>

              <div>
                <label htmlFor="staff-email" className="label">
                  Correo para iniciar sesión *
                </label>
                <input
                  id="staff-email"
                  type="email"
                  required
                  placeholder="Ej: recepcion@zentrafitness.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="field !bg-surface-2"
                />
              </div>

              <div>
                <label htmlFor="staff-password" className="label">
                  Contraseña inicial (mín. 6 caracteres) *
                </label>
                <input
                  id="staff-password"
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="field !bg-surface-2"
                />
              </div>

              <div>
                <label htmlFor="staff-rol" className="label">
                  Rol en el sistema *
                </label>
                <select
                  id="staff-rol"
                  value={rol}
                  onChange={(e) => setRol(e.target.value as Rol)}
                  className="field !bg-surface-2"
                >
                  <option value="recepcionista">
                    Recepción (Recepción, Caja, Socios y Prospectos)
                  </option>
                  <option value="admin">
                    Administrador (Acceso completo a finanzas y catálogo)
                  </option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setModalNuevo(false)}
                  className="btn btn-ghost !min-h-10"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={guardando} className="btn btn-primary !min-h-10">
                  {guardando && <Loader2 size={15} strokeWidth={1.5} className="animate-spin" />}
                  Crear cuenta
                </button>
              </div>
            </form>
            </div>
          </div>
        </Portal>
      )}

      {/* Modal: Editar trabajador / cambiar contraseña */}
      {editando && (
        <Portal>
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setEditando(null);
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Editar personal"
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4 backdrop-blur-xs"
          >
            <div className="panel-card modal-animate max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
            <div className="flex items-center justify-between border-b border-line/70 pb-3">
              <h3 className="section-title text-lg">Editar acceso de personal</h3>
              <button
                type="button"
                onClick={() => setEditando(null)}
                className="btn btn-ghost !min-h-8 !px-2"
                aria-label="Cerrar"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>

            <form onSubmit={guardarEdicion} className="mt-5 space-y-4">
              <div>
                <label htmlFor="edit-staff-nombre" className="label">
                  Nombre
                </label>
                <input
                  id="edit-staff-nombre"
                  type="text"
                  required
                  value={editNombre}
                  onChange={(e) => setEditNombre(e.target.value)}
                  className="field !bg-surface-2"
                />
              </div>

              <div>
                <label htmlFor="edit-staff-rol" className="label">
                  Rol
                </label>
                <select
                  id="edit-staff-rol"
                  value={editRol}
                  disabled={editando.id === adminId}
                  onChange={(e) => setEditRol(e.target.value as Rol)}
                  className="field !bg-surface-2"
                >
                  <option value="recepcionista">
                    Recepción (Recepción, Caja, Socios y Prospectos)
                  </option>
                  <option value="admin">Administrador (Acceso completo)</option>
                </select>
              </div>

              {editando.id !== adminId && (
                <div>
                  <label htmlFor="edit-staff-activo" className="label">
                    Estado de la cuenta
                  </label>
                  <select
                    id="edit-staff-activo"
                    value={editActivo ? 'activo' : 'inactivo'}
                    onChange={(e) => setEditActivo(e.target.value === 'activo')}
                    className="field !bg-surface-2"
                  >
                    <option value="activo">Activo (Puede iniciar sesión)</option>
                    <option value="inactivo">Inactivo (Acceso bloqueado)</option>
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="edit-staff-pass" className="label">
                  Nueva contraseña (dejar vacío para no cambiar)
                </label>
                <input
                  id="edit-staff-pass"
                  type="password"
                  minLength={6}
                  placeholder="Escribe solo si deseas cambiar su clave"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  className="field !bg-surface-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditando(null)}
                  className="btn btn-ghost !min-h-10"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={guardando} className="btn btn-primary !min-h-10">
                  {guardando && <Loader2 size={15} strokeWidth={1.5} className="animate-spin" />}
                  Guardar cambios
                </button>
              </div>
            </form>
            </div>
          </div>
        </Portal>
      )}

      {/* Modal: Confirmar eliminación de acceso */}
      {eliminando && (
        <Portal>
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget && !guardando) setEliminando(null);
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Confirmar eliminación de acceso"
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4 backdrop-blur-xs"
          >
            <div className="panel-card modal-animate max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
              <div className="flex items-center justify-between border-b border-line/70 pb-3">
                <h3 className="section-title flex items-center gap-2 text-lg text-bad">
                  <AlertTriangle size={18} strokeWidth={1.75} />
                  Eliminar acceso
                </h3>
                <button
                  type="button"
                  onClick={() => setEliminando(null)}
                  disabled={guardando}
                  className="btn btn-ghost !min-h-8 !px-2"
                  aria-label="Cerrar"
                >
                  <X size={16} strokeWidth={1.5} />
                </button>
              </div>

              <div className="mt-4 space-y-3 text-sm">
                <p className="leading-relaxed text-muted">
                  ¿Eliminar la cuenta de{' '}
                  <strong className="text-bone">{eliminando.nombre}</strong> (
                  <span className="font-mono text-xs text-bone">{eliminando.email}</span>)? Esta
                  acción quita su acceso de inicio de sesión permanentemente.
                </p>

                <p className="rounded-md border border-line/70 bg-surface-2/70 px-3 py-2 text-xs leading-relaxed text-muted">
                  Solo se pueden borrar cuentas sin movimientos previos. Si ya registró cobros o
                  turnos, podrás pasarla a <strong className="text-bone">Inactivo</strong> para
                  bloquear su ingreso sin perder el historial.
                </p>

                {errorEliminar && (
                  <div
                    role="alert"
                    className="rounded-md border border-bad/40 bg-bad/15 px-3 py-2 text-xs leading-relaxed text-bad"
                  >
                    {errorEliminar}
                  </div>
                )}
              </div>

              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEliminando(null)}
                  disabled={guardando}
                  className="btn btn-ghost !min-h-10"
                >
                  Cancelar
                </button>

                {puedeDesactivar ? (
                  <button
                    type="button"
                    onClick={desactivarEnLugarDeEliminar}
                    disabled={guardando}
                    className="btn btn-secondary !min-h-10"
                  >
                    {guardando && <Loader2 size={15} strokeWidth={1.5} className="animate-spin" />}
                    Pasar a Inactivo
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={confirmarEliminacion}
                    disabled={guardando}
                    className="btn !min-h-10 border border-bad/40 bg-bad/15 text-bad hover:bg-bad/25"
                  >
                    {guardando ? (
                      <Loader2 size={15} strokeWidth={1.5} className="animate-spin" />
                    ) : (
                      <Trash2 size={15} strokeWidth={1.5} />
                    )}
                    Sí, eliminar acceso
                  </button>
                )}
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* Modal: Confirmar reinicio de datos de prueba */}
      {modalReset && (
        <Portal>
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget && !limpiando) setModalReset(false);
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Confirmar limpieza de datos de prueba"
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink/80 p-4 backdrop-blur-xs"
          >
            <div className="panel-card modal-animate max-h-[90vh] w-full max-w-md overflow-y-auto p-6">
            <div className="flex items-center justify-between border-b border-line/70 pb-3">
              <h3 className="section-title text-lg">Limpiar datos de prueba</h3>
              <button
                type="button"
                onClick={() => setModalReset(false)}
                className="btn btn-ghost !min-h-8 !px-2"
                aria-label="Cerrar"
              >
                <X size={16} strokeWidth={1.5} />
              </button>
            </div>

            <form onSubmit={ejecutarLimpiezaPruebas} className="mt-4 space-y-4">
              <p className="text-sm leading-relaxed text-muted">
                Esta acción eliminará todos los <strong className="text-bone">socios</strong>,{' '}
                <strong className="text-bone">asistencias</strong>,{' '}
                <strong className="text-bone">membresías</strong>,{' '}
                <strong className="text-bone">ventas</strong> y{' '}
                <strong className="text-bone">turnos de caja (incluido el turno abierto)</strong>.
              </p>

              <div>
                <label htmlFor="reset-confirm" className="label">
                  Escribe <span className="font-mono text-bone">LIMPIAR</span> para confirmar
                </label>
                <input
                  id="reset-confirm"
                  type="text"
                  required
                  placeholder="LIMPIAR"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  className="field !bg-surface-2 font-mono"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalReset(false)}
                  className="btn btn-ghost !min-h-10"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={limpiando || confirmText.trim().toUpperCase() !== 'LIMPIAR'}
                  className="btn btn-primary !min-h-10"
                >
                  {limpiando && <Loader2 size={15} strokeWidth={1.5} className="animate-spin" />}
                  Confirmar limpieza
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
