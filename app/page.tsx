import FluidBackdrop, { AmbienceToggle } from "./components/FluidBackdrop";
import JellyStars from "./components/JellyStars";

const nav = [
  { title: "work", href: "#work", active: true },
  { title: "playground", href: "#playground" },
  { title: "about", href: "#about" },
];

const links = [
  { title: "Email", href: "mailto:" },
  { title: "LinkedIn", href: "#" },
  { title: "X / Twitter", href: "#" },
  { title: "Resume", href: "#" },
];

// Placeholder cards until the real project images are added.
const cards = [
  { id: "unigo", title: "Unigo", caption: "Helping students find their classroom on the first try." },
  { id: "hack-the-north", title: "Hack the North", caption: "Hack the North" },
  { id: "enroute-2-success", title: "Enroute 2 Success", caption: "Enroute 2 Success" },
];

const text = "text-[15px] leading-[1.5] tracking-[-0.01em]";

function LinkList() {
  return (
    <ul className="flex flex-col gap-[7px]">
      {links.map((l) => (
        <li key={l.title}>
          <a href={l.href} className="transition-opacity hover:opacity-50">
            {l.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

export default function Home() {
  return (
    <>
      <FluidBackdrop />

      <main className={`relative z-10 flex flex-col px-[43px] text-[#333] lg:flex-row ${text}`}>
        <aside className="flex w-full flex-col justify-between pt-[100px] lg:sticky lg:top-0 lg:h-screen lg:w-[320px] lg:shrink-0 lg:pb-[26vh]">
          <nav className="flex flex-col gap-[7px]">
            {nav.map((n) => (
              <a
                key={n.title}
                href={n.href}
                aria-current={n.active ? "page" : undefined}
                className={`w-fit transition-colors hover:text-[#333] ${n.active ? "text-[#333]" : "text-[#9a9a9a]"}`}
              >
                {n.title}
              </a>
            ))}
          </nav>
          <div className="hidden flex-col gap-6 lg:flex">
            <LinkList />
            <AmbienceToggle className="text-[#9a9a9a]" />
          </div>
        </aside>

        <section id="work" className="min-w-0 max-w-[853px] flex-1 pt-16 lg:pt-[96px]">
          <p className="text-[#666]">Studying Interaction Design @ University of Waterloo.</p>
          <h1 className="mt-[18px] max-w-[760px] font-display text-[30px] font-medium leading-[1.1] tracking-[-0.025em] text-[#333] sm:text-[36px]">
            Joy Zhang is a product designer who builds the system and{" "}
            <span className="text-[#6b6b6b]">perfects the details.</span>
          </h1>
          <p className="mt-[26px] flex items-center gap-[10px] text-[#555]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/stars/star-mint.svg" alt="" width={22} height={22} className="-ml-[4px]" />
            Seeking Summer 2027 internship
          </p>

          <div className="mt-[50px] flex flex-col gap-12">
            {cards.map((c) => (
              <a
                key={c.id}
                id={c.id}
                href={`#${c.id}`}
                aria-label={c.title}
                className="relative block aspect-[853/497] w-full scroll-mt-12 bg-[#e8e8e8] transition-opacity hover:opacity-90"
              >
                <span className="absolute bottom-[16px] left-[24px] text-[#555]">{c.caption}</span>
              </a>
            ))}
          </div>

          <div className="mt-16 flex flex-col gap-6 lg:hidden">
            <LinkList />
            <AmbienceToggle className="text-[#9a9a9a]" />
          </div>
        </section>
      </main>

      {/* Footer: the jelly stars rest here behind frosted glass; drag them out to see them clearly. */}
      <footer className={`relative mt-32 h-[420px] ${text}`}>
        <JellyStars />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 bg-[#fafafa]/30 backdrop-blur-[14px]"
          style={{ maskImage: "linear-gradient(to bottom, transparent 0, black 64px)" }}
        />
        <div className="pointer-events-none relative z-30 flex h-full flex-col justify-end gap-8 p-12 [&_a]:pointer-events-auto">
          <LinkList />
          <p className="opacity-50">Designed by joy!</p>
        </div>
      </footer>
    </>
  );
}
