const { components } = require("../../registry.json");

module.exports = (client) => {
  for (const file of components) {
    const component = require(`../../components/${file}`);
    const collection = client[file.split("/")[0]];
    const name = component.data.name;
    if (!name || collection.has(name) || typeof component.execute !== "function") {
      throw new Error("Invalid or duplicate component");
    }
    collection.set(name, component);
  }
};
