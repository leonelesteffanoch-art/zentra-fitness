-- Calcula fecha_fin en meses calendario más días adicionales (ej: 105 días = 3 meses + 15 días)
create or replace function public.registrar_membresia(
  p_socio_id uuid, p_plan_id uuid, p_fecha_inicio date, p_pagos jsonb default '[]'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_plan planes; v_turno uuid; v_mem uuid; v_pago jsonb; v_sum numeric := 0; v_grupo uuid := gen_random_uuid(); v_fecha_fin date;
begin
  select * into v_plan from planes where id = p_plan_id and gym_id = mi_gym_id() and activo;
  if not found then raise exception 'Plan no valido'; end if;
  perform 1 from socios where id = p_socio_id and gym_id = mi_gym_id();
  if not found then raise exception 'Socio no valido'; end if;

  select id into v_turno from turnos_caja where gym_id = mi_gym_id() and estado='ABIERTO';
  if v_turno is null and jsonb_array_length(p_pagos) > 0 then
    raise exception 'No hay turno abierto para registrar el cobro';
  end if;

  for v_pago in select * from jsonb_array_elements(p_pagos) loop
    v_sum := v_sum + (v_pago->>'monto')::numeric;
  end loop;
  if v_sum > v_plan.precio then raise exception 'El pago excede el precio del plan'; end if;

  if v_plan.duracion_dias = 365 then
    v_fecha_fin := (p_fecha_inicio + interval '12 months')::date;
  elsif v_plan.duracion_dias >= 30 then
    v_fecha_fin := ((p_fecha_inicio + make_interval(months => (v_plan.duracion_dias / 30)))::date
                    + (v_plan.duracion_dias % 30));
  else
    v_fecha_fin := p_fecha_inicio + v_plan.duracion_dias;
  end if;

  insert into membresias(gym_id, socio_id, plan_id, fecha_inicio, fecha_fin, precio_total, created_by)
  values (mi_gym_id(), p_socio_id, p_plan_id, p_fecha_inicio,
          v_fecha_fin, v_plan.precio, auth.uid())
  returning id into v_mem;

  for v_pago in select * from jsonb_array_elements(p_pagos) loop
    insert into movimientos_caja(gym_id, turno_id, tipo, categoria, concepto, monto, metodo,
                                 socio_id, membresia_id, grupo_pago_id, registrado_por)
    values (mi_gym_id(), v_turno, 'INGRESO', 'MEMBRESIA', 'Membresía ' || v_plan.nombre,
            (v_pago->>'monto')::numeric, v_pago->>'metodo', p_socio_id, v_mem, v_grupo, auth.uid());
  end loop;
  return v_mem;
end $$;
