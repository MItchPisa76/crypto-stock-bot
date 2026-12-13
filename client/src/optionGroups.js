/**
 * How the strategy options form (components/strategies/StrategyOptions.jsx) lays out an option list.
 * Options without a `section` are the strategy's own rules, shown first. The others go into folding panels by
 * `section` (e.g. 'Position signals'), and inside a panel into boxes by `group`, in the order they come.
 */

/** { plain: [option], sections: [{ name, groups: [{ name, hint, options }] }] } */
export function groupOptions(options) {
  const plain = []
  const sections = []
  for (const o of options) {
    if (!o.section) { plain.push(o); continue }
    let section = sections.find((s) => s.name === o.section)
    if (!section) sections.push(section = { name: o.section, groups: [] })
    const name = o.group || o.section
    let group = section.groups.find((g) => g.name === name)
    if (!group) section.groups.push(group = { name, hint: o.groupHint || '', options: [] })
    group.options.push(o)
  }
  return { plain, sections }
}

/** A group is off when its first option (its switch) is set to 'off'; its other fields are then not used. */
export const groupIsOff = (group, values) => values[group.options[0]?.key] === 'off'

/** How many of these options differ from `base`. */
export const changedCount = (options, values, base) => options.filter((o) => values[o.key] !== base[o.key]).length
