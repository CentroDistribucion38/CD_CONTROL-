-- Quién manda la ubicación de cada placa: el usuario de CONTROL con sesión en el celular y cuándo mandó por última vez.
-- Sirve para saber a quién corresponde una placa que aparece en el mapa (p. ej. una escrita mal).
alter table public.gps_vehiculos add column if not exists ultimo_usuario text;
alter table public.gps_vehiculos add column if not exists ultimo_envio timestamptz;
