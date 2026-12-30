import { Meta, Title } from "@solidjs/meta";

const ABOUT =
  "Listen to the Quran and understand it in your own language: the recitation verse by verse, each followed by a translation read by a person.";

export default function Home() {
  return (
    <main class="mx-auto max-w-2xl p-8">
      <Title>quranprism</Title>
      <Meta name="description" content={ABOUT} />
      <h1 class="text-2xl font-semibold">quranprism</h1>
      <p class="mt-3 text-muted-foreground">{ABOUT}</p>
    </main>
  );
}
