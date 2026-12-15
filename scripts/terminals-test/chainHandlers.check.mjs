// Merging two sets of event props (src/lib/chainHandlers.ts).

import { chainHandlers } from "../../src/lib/chainHandlers.ts";

export default function (check) {
  const calls = [];
  const merged = chainHandlers(
    { onPointerEnter: () => calls.push("card"), title: "a" },
    { onPointerEnter: () => calls.push("hint"), onBlur: () => calls.push("blur"), title: "b" },
  );
  merged.onPointerEnter();
  check("both handlers run, in order", calls.join() === "card,hint", calls.join());
  merged.onBlur();
  check("a handler in one set is kept", calls.at(-1) === "blur");
  check("a non-function takes the last value", merged.title === "b");
  check("an empty call gives an empty object", Object.keys(chainHandlers()).length === 0);
}
