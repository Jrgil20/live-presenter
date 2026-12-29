import { createRoot } from "react-dom/client";
import { Home } from "../home/Home";
import "@fontsource-variable/manrope/wght.css";
import "@fontsource/ibm-plex-mono/400.css";
import "../tokens.css";

createRoot(document.getElementById("root")!).render(<Home />);
