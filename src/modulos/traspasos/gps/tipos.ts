import type { Zona } from "./motor";

/** Un vehículo tal como se ve ahora en el mapa. */
export type VehiculoVivo = {
  id: string; nombre: string; placa: string | null;
  lat: number; lng: number; velocidad: number | null; rumbo: number | null;
  fixEn: string; zonaId: string | null;
  /** El usuario de CONTROL que mandó la última ubicación desde su celular. */
  quien?: string | null;
};
/** Una entrada a una zona (salida vacía = sigue adentro). `zona` es el id de la zona. */
export type VisitaGps = { id: string; vehiculo: string; zona: string; entrada: string; salida: string | null };
/** Todo lo que pinta la pantalla en un momento, venga de Traccar o del modo demo. */
export type Instantanea = { zonas: Zona[]; vehiculos: VehiculoVivo[]; visitas: VisitaGps[]; ahora: string; demo: boolean };

/** Colores vivos para las zonas nuevas (se ven sobre el satélite); cada zona se puede cambiar a cualquier color. */
export const COLORES_ZONA = ["#2979ff", "#00e676", "#ff6d00", "#d500f9", "#ff1744", "#00e5ff", "#ffea00", "#f50057"];
