import { Meta, Title } from "@solidjs/meta";

import { texts } from "~/texts.en";

export default function Home() {
  return (
    <main class="mx-auto max-w-2xl p-8">
      <Title>{texts.name}</Title>
      <Meta name="description" content={texts.about} />
      <h1 class="text-2xl font-semibold">{texts.name}</h1>
      <p class="mt-3 text-muted-foreground">{texts.about}</p>
    </main>
  );
}
