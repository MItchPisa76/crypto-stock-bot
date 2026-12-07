export default (api) => { api.tab({ id: "broken", label: "Broken" }); throw new Error("boom"); };
