import { render } from "preact";
import { App, loadFlcJson } from "./App";
import "./index.css";
import "@m3e/web/theme";
import "@m3e/icons";

loadFlcJson()
    .then(flc => render(<App flc={flc} />, document.getElementById("root")!))
    .catch(error => {
        console.error(error);
        render(<div className="p-4">Failed to load flc.json from all mirrors. Check your network connection.</div>, document.getElementById("root")!);
    });
