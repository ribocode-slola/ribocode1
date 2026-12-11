import { Structure, Unit } from 'molstar/lib/mol-model/structure';
import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import { inferSpeciesKeyFromModel, type RpNameLookupBySpecies } from './rpNameTable';

export type RibosomeSubunitType = 'All' | 'Large' | 'Small' | 'Other';
export const RibosomeSubunitTypes: RibosomeSubunitType[] = ['All', 'Large', 'Small', 'Other'];
export type SubunitAssignment = Exclude<RibosomeSubunitType, 'All'>;
export type SubunitOverrides = Record<string, SubunitAssignment>;

export interface SubunitEvidence {
    chainId: string;
    description: string;
    inferred: SubunitAssignment;
    assignment: SubunitAssignment;
    reason: string;
    overridden: boolean;
}

export function restoreSubunitOverrides(input: unknown): SubunitOverrides {
    if (input === undefined) return {};
    if (!Array.isArray(input)) {
        console.warn('Invalid subunit overrides in session.');
        return {};
    }
    const entries: Array<[string, SubunitAssignment]> = [];
    for (const item of input) {
        if (item && typeof item === 'object' && typeof item.chainId === 'string' && item.chainId.trim()
            && (item.assignment === 'Large' || item.assignment === 'Small' || item.assignment === 'Other')) {
            entries.push([item.chainId, item.assignment]);
        } else {
            console.warn('Ignoring invalid subunit override in session:', item);
        }
    }
    return Object.fromEntries(entries);
}

export function serializeSubunitOverrides(overrides: SubunitOverrides) {
    return Object.entries(overrides).map(([chainId, assignment]) => ({ chainId, assignment }));
}

export interface SubunitInferenceConfidence {
    level: 'high' | 'medium' | 'low';
    reason: string;
    metrics: {
        chainCount: number;
        largeCount: number;
        smallCount: number;
        otherCount: number;
        descriptionClassifiedCount: number;
        usedExplicitPrefixStrategy: boolean;
    };
}

const value = (input: unknown) => {
    const text = String(input ?? '').trim();
    return text === '?' || text === '.' ? '' : text;
};

function descriptionEvidence(description: string): Array<{ assignment: 'Large' | 'Small'; reason: string }> {
    const text = description.toLowerCase();
    const results: Array<{ assignment: 'Large' | 'Small'; reason: string }> = [];
    const add = (assignment: 'Large' | 'Small', reason: string) => results.push({ assignment, reason });
    const ribosomalProtein = /\bribosomal protein\b/.test(text);
    if (ribosomalProtein && /\b(?:50|60)s\b/.test(text)) add('Large', `Entity description: ${description}`);
    if (ribosomalProtein && /\b(?:30|40)s\b/.test(text)) add('Small', `Entity description: ${description}`);
    if (ribosomalProtein && /\bribosomal protein\s+(?:[uebm])?l\d/i.test(text)) add('Large', `Protein name: ${description}`);
    if (ribosomalProtein && /\bribosomal protein\s+(?:[uebm])?s\d/i.test(text)) add('Small', `Protein name: ${description}`);
    if (/\b(?:ribosomal\s+rna|rrna)\b/.test(text)) {
        if (/\b(?:large subunit|lsu)\b/.test(text)) add('Large', `rRNA annotation: ${description}`);
        if (/\b(?:small subunit|ssu)\b/.test(text)) add('Small', `rRNA annotation: ${description}`);
        if (/\b(?:18)s\b/.test(text)) add('Small', `rRNA annotation: ${description}`);
        if (/\b(?:28|25|23|5\.8|5)s\b/.test(text)) add('Large', `rRNA annotation: ${description}`);
    }
    return results;
}

export function getSubunitToChainIds(
    structure: Structure,
    options: { chainToUniprot?: Map<string, string>; rpNameLookup?: Map<string, string> | RpNameLookupBySpecies; overrides?: SubunitOverrides } = {},
): { subunitToChainIds: Map<RibosomeSubunitType, Set<string>>; confidence: SubunitInferenceConfidence; evidence: SubunitEvidence[] } {
    const subunitToChainIds = new Map<RibosomeSubunitType, Set<string>>([
        ['All', new Set()], ['Large', new Set()], ['Small', new Set()], ['Other', new Set()],
    ]);
    const evidence = new Map<string, SubunitEvidence>();
    let descriptionClassifiedCount = 0;
    for (const unit of structure.units ?? []) {
        if (unit.kind !== undefined && !Unit.isAtomic(unit)) continue;
        const model = unit.model;
        const chains = model.atomicHierarchy?.chains;
        if (!chains) continue;
        const source = model.sourceData;
        const db = source && MmcifFormat.is(source) ? source.data.db : undefined;
        const descriptions = new Map<string, string>();
        const entity = db?.entity;
        if (entity) for (let i = 0; i < entity._rowCount; i++) descriptions.set(value(entity.id.value(i)), value(entity.pdbx_description.value(i)));
        const lookup = options.rpNameLookup;
        const species = lookup && 'all' in lookup ? inferSpeciesKeyFromModel(model) : undefined;
        const families = lookup && 'all' in lookup ? (species ? lookup[species] : undefined) : lookup;
        for (let i = 0; i < chains._rowCount; i++) {
            const chainId = value(chains.auth_asym_id?.value(i)) || value(chains.label_asym_id?.value(i));
            if (!chainId || evidence.has(chainId)) continue;
            const description = descriptions.get(value(chains.label_entity_id?.value(i))) ?? '';
            const hints = descriptionEvidence(description);
            const accession = options.chainToUniprot?.get(chainId);
            const family = accession ? families?.get(accession) : undefined;
            // eL41 has a documented location exception; do not infer it from its name alone.
            if (family && !/^eL41$/i.test(family)) {
                if (/^[uebm]L\d/i.test(family)) hints.push({ assignment: 'Large', reason: `UniProt ${accession}: family ${family}` });
                if (/^[uebm]S\d/i.test(family)) hints.push({ assignment: 'Small', reason: `UniProt ${accession}: family ${family}` });
            }
            const distinct = new Set(hints.map(hint => hint.assignment));
            const uncertainL41 = /^eL41$/i.test(family ?? '') || /\bribosomal protein\s+(?:e)?l41\b/i.test(description);
            const inferred: SubunitAssignment = !uncertainL41 && distinct.size === 1 ? hints[0].assignment : 'Other';
            const reason = uncertainL41 ? 'L41 / eL41 has a known subunit-location exception; review this chain'
                : distinct.size > 1 ? `Conflicting evidence: ${hints.map(hint => hint.reason).join('; ')}`
                : hints.length ? hints.map(hint => hint.reason).join('; ') : 'No reliable subunit annotation';
            const override = Object.hasOwn(options.overrides ?? {}, chainId) ? options.overrides?.[chainId] : undefined;
            const assignment = override ?? inferred;
            evidence.set(chainId, { chainId, description, inferred, assignment, reason, overridden: override !== undefined });
            subunitToChainIds.get('All')!.add(chainId);
            subunitToChainIds.get(assignment)!.add(chainId);
            if (inferred !== 'Other' && descriptionEvidence(description).length) descriptionClassifiedCount++;
        }
    }
    const chainCount = evidence.size;
    const largeCount = subunitToChainIds.get('Large')!.size;
    const smallCount = subunitToChainIds.get('Small')!.size;
    const otherCount = subunitToChainIds.get('Other')!.size;
    const confidence: SubunitInferenceConfidence = {
        level: !chainCount || !largeCount || !smallCount || otherCount / chainCount >= 0.6 ? 'low'
            : otherCount / chainCount >= 0.2 ? 'medium' : 'high',
        reason: 'Coverage is not a guarantee of biological correctness; review assignments and unresolved chains.',
        metrics: { chainCount, largeCount, smallCount, otherCount, descriptionClassifiedCount, usedExplicitPrefixStrategy: false },
    };
    return { subunitToChainIds, confidence, evidence: Array.from(evidence.values()) };
}
