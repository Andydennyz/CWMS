import type { RoutePath } from "@/router.tsx";

type Site = {
  name: string;
  tagline: string;
  nav: Array<{ label: string; to: RoutePath }>;
};

export const site: Site = {
  name: "Washworks",
  tagline: "Run your car wash and carpet cleaning business from one secure workspace.",
  nav: [{ label: "Home", to: "/" }],
};
