import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Joy Zhang",
  description:
    "Joy Zhang is a product designer who builds the system and perfects the details. Studying Interaction Design at the University of Waterloo.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
