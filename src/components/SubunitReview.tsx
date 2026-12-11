import { useState } from 'react';
import type { SubunitAssignment, SubunitEvidence } from '../utils/subunit';

interface Props {
    dataset: string;
    evidence: SubunitEvidence[];
    disabled: boolean;
    onChange: (chainId: string, assignment: SubunitAssignment | undefined) => void;
}

export default function SubunitReview({ dataset, evidence, disabled, onChange }: Props) {
    const [query, setQuery] = useState('');
    if (!evidence.length) return null;
    const unresolved = evidence.filter(row => row.assignment === 'Other').length;
    const search = query.trim().toLowerCase();
    const rows = evidence.filter(row => !search || [
        row.chainId, row.assignment, row.inferred, row.description, row.reason,
        row.overridden ? 'manually overridden' : 'automatic',
        ...(row.assignment === 'Other' || row.inferred === 'Other' ? ['unassigned'] : []),
    ].some(value => value.toLowerCase().includes(search)));
    return <details>
        <summary>Review {dataset} subunit assignments ({unresolved} other / unassigned)</summary>
        <p>Assignments are inferred from annotations and can be incomplete or incorrect. Other includes unassigned chains and associated factors. Changes apply to both viewers and are saved with the session.</p>
        {disabled && <p role="status">Assignments cannot be changed while this dataset is loading or a movie is running.</p>}
        <input
            className="chain-selection-table-search"
            type="text"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search chain, assignment, evidence..."
            aria-label={`${dataset} subunit assignment search`}
            title="Filter subunit assignments by chain, assignment or evidence."
        />
        {rows.length === 0 && <p role="status">No matching chains.</p>}
        <table>
            <thead><tr><th>Chain</th><th>Assignment</th><th>Evidence</th></tr></thead>
            <tbody>{rows.map(row => <tr key={row.chainId}>
                <th scope="row">{row.chainId}</th>
                <td><select aria-label={`${dataset} chain ${row.chainId} subunit assignment`} disabled={disabled}
                    value={row.overridden ? row.assignment : 'auto'}
                    onChange={event => {
                        const assignment = event.target.value;
                        if (assignment === 'auto') onChange(row.chainId, undefined);
                        else if (assignment === 'Large' || assignment === 'Small' || assignment === 'Other') onChange(row.chainId, assignment);
                        else console.error('Unsupported subunit assignment:', assignment);
                    }}>
                    <option value="auto">Automatic: {row.inferred === 'Other' ? 'Other / unassigned' : row.inferred}</option>
                    <option value="Large">Large</option>
                    <option value="Small">Small</option>
                    <option value="Other">Other / unassigned</option>
                </select></td>
                <td>{row.reason}{row.overridden && ' (manually overridden)'}</td>
            </tr>)}</tbody>
        </table>
    </details>;
}
