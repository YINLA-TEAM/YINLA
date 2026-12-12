const { parseFragment } = require("parse5");

function attr(node, name) {
  return node?.attrs?.find((item) => item.name === name)?.value;
}

// Only the three simple selectors used by the two public data feeds.
function findAll(root, selector) {
  const stack = [...(root?.childNodes ?? [])].reverse();
  const result = [];
  while (stack.length) {
    const node = stack.pop();
    const matches = selector.startsWith(".")
      ? attr(node, "class")?.split(/\s+/).includes(selector.slice(1))
      : selector.startsWith("#") && selector !== "#text"
        ? attr(node, "id") === selector.slice(1)
        : node.nodeName === selector;
    if (matches) result.push(node);
    const children = node.childNodes ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
  return result;
}

function text(node) {
  return findAll(node, "#text").map((part) => part.value).join("").trim();
}

module.exports = { attr, findAll, parseFragment, text };
