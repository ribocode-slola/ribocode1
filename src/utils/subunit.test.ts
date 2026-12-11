import { readFileSync } from 'node:fs';
import { vi } from 'vitest';
import { CIF } from 'molstar/lib/mol-io/reader/cif';
import { Structure } from 'molstar/lib/mol-model/structure';
import { trajectoryFromMmCIF } from 'molstar/lib/mol-model-formats/structure/mmcif';
import { getSubunitToChainIds, restoreSubunitOverrides, serializeSubunitOverrides } from './subunit';

async function loadStructure(file: string) {
    return parseStructure(readFileSync(file, 'utf8'));
}

async function parseStructure(text: string) {
    const parsed = await CIF.parseText(text).run();
    if (parsed.isError) throw new Error(parsed.message);
    const trajectory = await trajectoryFromMmCIF(parsed.result.blocks[0]).run();
    return Structure.ofModel(trajectory.representative);
}

describe('subunit inference from real mmCIF metadata', () => {
    it.each(['6XU6.cif', '6xu8.cif'])('classifies annotated chains in %s without guessing chain prefixes', async file => {
        const structure = await loadStructure(`data/input/${file}`);
        const result = getSubunitToChainIds(structure);
        const chain = (id: string) => result.evidence.find(row => row.chainId === id);
        expect(chain('A5')).toMatchObject({ assignment: 'Large', description: '28S ribosomal RNA' });
        expect(chain('B2')).toMatchObject({ assignment: 'Small', description: '18S ribosomal RNA' });
        expect(chain('A7')).toMatchObject({ assignment: 'Large', description: '5S ribosomal RNA' });
        expect(chain('A8')).toMatchObject({ assignment: 'Large', description: '5.8S ribosomal RNA' });
        expect(chain('AP')).toMatchObject({ assignment: 'Other', description: 'GEO07301p1' });
        expect(chain('Ag')).toMatchObject({ assignment: 'Other' });
        expect(chain('A9')).toMatchObject({ assignment: 'Other', description: '2S ribosomal RNA' });
        expect(result.subunitToChainIds.get('Other')?.has('B2')).toBe(false);
    }, 120000);

    it('recognises 4UG0 rRNAs from metadata rather than L/S chain prefixes', async () => {
        const result = getSubunitToChainIds(await loadStructure('data/input/4ug0.cif'));
        for (const id of ['L5', 'L7', 'L8']) expect(result.subunitToChainIds.get('Large')?.has(id)).toBe(true);
        expect(result.subunitToChainIds.get('Small')?.has('S2')).toBe(true);
        expect(result.evidence.find(row => row.chainId === 'Sg')).toMatchObject({ assignment: 'Other' });
    }, 120000);

    it('applies and removes overrides without changing inferred evidence', async () => {
        const structure = await loadStructure('data/input/6XU6.cif');
        const result = getSubunitToChainIds(structure, { overrides: { B2: 'Large', AP: 'Small' } });
        expect(result.evidence.find(row => row.chainId === 'B2')).toMatchObject({ inferred: 'Small', assignment: 'Large', overridden: true });
        expect(result.subunitToChainIds.get('Large')?.has('B2')).toBe(true);
        expect(result.subunitToChainIds.get('Small')?.has('B2')).toBe(false);
        expect(getSubunitToChainIds(structure).evidence.find(row => row.chainId === 'B2')).toMatchObject({ assignment: 'Small', overridden: false });
    }, 120000);

    it('uses family evidence, detects conflicts and treats L41 as unresolved', async () => {
        const structure = await loadStructure('data/input/6XU6.cif');
        const chainToUniprot = new Map([['AP', 'P12345'], ['A5', 'P12345'], ['AA', 'P67890']]);
        const rpNameLookup = new Map([['P12345', 'eS1'], ['P67890', 'eL41']]);
        const result = getSubunitToChainIds(structure, { chainToUniprot, rpNameLookup });
        expect(result.evidence.find(row => row.chainId === 'AP')).toMatchObject({ assignment: 'Small', reason: expect.stringContaining('eS1') });
        expect(result.evidence.find(row => row.chainId === 'A5')).toMatchObject({ assignment: 'Other', reason: expect.stringContaining('Conflicting') });
        expect(result.evidence.find(row => row.chainId === 'AA')).toMatchObject({ assignment: 'Other', reason: expect.stringContaining('exception') });
    }, 120000);
});

it('keeps ambiguous mitochondrial-sized RNA, factors and arbitrary chain prefixes unassigned', async () => {
    const descriptions = [
        ['A', '16S ribosomal RNA'],
        ['S', '12S ribosomal RNA'],
        ['L', 'ribosome assembly factor binding 60S subunit'],
        ['C', '23S ribosomal RNA'],
        ['X', '50S ribosomal protein L2'],
        ['Y', '30S ribosomal protein S3'],
    ];
    const cif = `data_test
loop_
_entity.id
_entity.type
_entity.pdbx_description
${descriptions.map(([_, description], i) => `${i + 1} polymer '${description}'`).join('\n')}
loop_
_entity_poly.entity_id
_entity_poly.type
${descriptions.map((_, i) => `${i + 1} 'polypeptide(L)'`).join('\n')}
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.pdbx_PDB_ins_code
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.occupancy
_atom_site.B_iso_or_equiv
_atom_site.auth_seq_id
_atom_site.auth_asym_id
_atom_site.pdbx_PDB_model_num
${descriptions.map(([id], i) => `ATOM ${i + 1} C CA . GLY ${id} ${i + 1} 1 ? ${i} 0 0 1 10 1 ${id} 1`).join('\n')}
`;
    const result = getSubunitToChainIds(await parseStructure(cif));
    for (const id of ['A', 'S', 'L']) expect(result.subunitToChainIds.get('Other')?.has(id)).toBe(true);
    for (const id of ['C', 'X']) expect(result.subunitToChainIds.get('Large')?.has(id)).toBe(true);
    expect(result.subunitToChainIds.get('Small')?.has('Y')).toBe(true);
});

it('round trips and validates override state', () => {
    const saved = serializeSubunitOverrides({ A5: 'Other', B2: 'Small' });
    expect(restoreSubunitOverrides(saved)).toEqual({ A5: 'Other', B2: 'Small' });
    expect(restoreSubunitOverrides(undefined)).toEqual({});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
        expect(restoreSubunitOverrides([{ chainId: 'A', assignment: 'All' }, null])).toEqual({});
        expect(warn).toHaveBeenCalledTimes(2);
    } finally { warn.mockRestore(); }
});
