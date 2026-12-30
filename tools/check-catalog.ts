// Every outside package has one version for the whole repository: the catalog in
// the root package.json. An app or package only says "catalog:". Peer ranges are
// left alone, because they say what a package works with and install nothing.
import { Glob } from "bun";

type Versions = Record<string, string>;
interface Manifest {
  dependencies?: Versions;
  devDependencies?: Versions;
  optionalDependencies?: Versions;
}
interface Root extends Manifest {
  workspaces: { packages: string[]; catalog: Versions };
}

const root = `${import.meta.dir}/..`;
const read = (path: string): Promise<unknown> => Bun.file(`${root}/${path}`).json();
const { packages, catalog } = ((await read("package.json")) as Root).workspaces;

const wrong: string[] = [];
const used = new Set<string>();
const paths = ["package.json"];
for (const pattern of packages) {
  for await (const path of new Glob(`${pattern}/package.json`).scan(root)) paths.push(path);
}
for (const path of paths) {
  const { dependencies, devDependencies, optionalDependencies } = (await read(path)) as Manifest;
  for (const [name, version] of Object.entries({
    ...dependencies,
    ...devDependencies,
    ...optionalDependencies,
  })) {
    if (version.startsWith("workspace:")) continue;
    if (version !== "catalog:")
      wrong.push(`${path}: "${name}" says ${version}. It has to say "catalog:".`);
    else used.add(name);
  }
}
for (const [name, version] of Object.entries(catalog)) {
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version))
    wrong.push(`catalog: "${name}" says ${version}, and not one exact version.`);
  if (!used.has(name)) wrong.push(`catalog: nobody uses "${name}".`);
}

// The images install on their own. A package that is missing there stops `make up` or the
// production build, and nothing else notices.
const images = ["bun-dev.Dockerfile", "web.Dockerfile"].map((name) => `infra/docker/${name}`);
const copies = await Promise.all(images.map((path) => Bun.file(`${root}/${path}`).text()));
const stack = await Bun.file(`${root}/docker-compose.yml`).text();
for (const path of paths.slice(1)) {
  const folder = path.replace("/package.json", "");
  copies.forEach((image, at) => {
    if (!image.includes(`COPY ${path} `))
      wrong.push(`${images[at]}: ${path} is not copied before the install.`);
  });
  const mounts = stack.split(`- /app/${folder}/node_modules\n`).length - 1;
  if (mounts !== 2 || !stack.includes(`/repo/${folder}/node_modules`))
    wrong.push(
      `docker-compose.yml: ${folder}/node_modules has to stand beside those of the others.`,
    );
}

if (wrong.length > 0) {
  console.error(wrong.join("\n"));
  process.exit(1);
}
