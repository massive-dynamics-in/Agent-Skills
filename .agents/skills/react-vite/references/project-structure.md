# Setup, layout and routing

```bash
npm create vite@latest my-app -- --template react-ts
cd my-app
npm install
npm install react-router @tanstack/react-query
```

```
index.html
vite.config.ts
public/                  # copied as is
src/
├── main.tsx             # providers and router
├── router.tsx
├── layouts/
├── pages/
├── features/  components/  hooks/  lib/  stores/   # see the react skill
└── index.css
```

## Path alias

Declare it once in tsconfig (`"paths": { "@/*": ["./src/*"] }`, in the root and app configs) and let Vite read it:

```ts
// vite.config.ts
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  server: {
    proxy: { "/api": "http://localhost:3000" },
  },
});
```

(`resolve.tsconfigPaths` is Vite 8; older versions use `resolve.alias`.) The dev proxy avoids CORS locally.

## Routing (React Router 7 and later)

```tsx
// src/router.tsx
import { createBrowserRouter } from "react-router";

export const router = createBrowserRouter([
  {
    path: "/",
    lazy: async () => ({ Component: (await import("./layouts/AppLayout")).AppLayout }),
    children: [
      { index: true, lazy: async () => ({ Component: (await import("./pages/HomePage")).HomePage }) },
      { path: "*", element: <p>Page not found</p> },
    ],
  },
]);
```

```tsx
// src/main.tsx
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router/dom";
import { router } from "./router";
import "./index.css";

const queryClient = new QueryClient();
const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
```

Route guards in the client are for user experience only; the API enforces access.
