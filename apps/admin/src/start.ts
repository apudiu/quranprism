// The small script inside the page: it runs before anything is drawn. vite.config.ts bundles it.
import { showSavedTheme } from "@qp/ui/theme-store";

showSavedTheme("admin");
