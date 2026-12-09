// Se muestra mientras se abre el detalle de una reserva.
// Next.js lo usa como <Suspense> de la página: como la página lee el número de la reserva
// de la dirección (useParams), con cacheComponents Next pide este "mientras tanto".
export default function Cargando() {
  return (
    <main className="pagina">
      <p>Cargando reserva…</p>
    </main>
  );
}
