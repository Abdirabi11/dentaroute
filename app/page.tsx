import { OfferBuilder } from "@/components/offer/OfferBuilder";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col items-center bg-zinc-50 px-6 py-10 font-sans dark:bg-black">
      <header className="mb-8 w-full max-w-6xl">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Treatment Plan &amp; Offer Generator
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Build a patient&apos;s FDI dental chart, price each procedure, and export a
          high-fidelity offer PDF.
        </p>
      </header>
      <OfferBuilder />
    </div>
  );
}
