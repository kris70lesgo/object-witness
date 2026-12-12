import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Object Witness",
  description: "Question the objects in your room.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
