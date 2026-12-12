import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "@pixel2svg/ui";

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
