import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { configureApiClient } from "@sarap/api-client";
import { App } from "./App";
import { AuthProvider } from "./auth/AuthContext";

configureApiClient({ baseUrl: import.meta.env.VITE_API_BASE_URL ?? "/api/v1" });
import "@fontsource/noto-sans-sc/400.css";
import "@fontsource/noto-sans-sc/700.css";
import "./styles.css";
import "ol/ol.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
