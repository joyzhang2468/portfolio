import HoloShoreline from "../components/HoloShoreline";

export const metadata = { title: "Shoreline · Joy Zhang" };

// Experimental page: a holographic-foil beach. Separate from the homepage.
export default function ShorelinePage() {
  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#efe7d8]">
      <HoloShoreline />
    </main>
  );
}
