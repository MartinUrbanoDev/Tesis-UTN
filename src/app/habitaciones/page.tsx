import {habitaciones}   from '@/data/habitaciones';

export default function HabitacionesPage() {
    return ( 
        <main>
            <h1>
                Habitaciones
            </h1>
            <ul>
                {habitaciones.map((habitacion) => (
                    <li key={habitacion.id}>
                       {habitacion.numero} - {habitacion.estado} 
                    </li>
                ))}
            </ul>
        </main>
    )
}