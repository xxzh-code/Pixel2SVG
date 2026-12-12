import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@pixel2svg/ui/styles/app.css";

import { App } from "./app/App";

import "./styles/global.css";

const container = document.getElementById("root");

if (!container) {
  throw new Error('Pixel2SVG: #root container not found in index.html');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
