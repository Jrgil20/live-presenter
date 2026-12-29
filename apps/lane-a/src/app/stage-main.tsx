import { createRoot } from "react-dom/client";
import "../tokens.css";
import { StageWindow } from "./StageWindow";

createRoot(document.getElementById("root")!).render(<StageWindow />);
