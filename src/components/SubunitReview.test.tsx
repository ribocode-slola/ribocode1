import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import SubunitReview from './SubunitReview';
import type { SubunitEvidence } from '../utils/subunit';

const evidence: SubunitEvidence[] = [
    { chainId: 'A5', description: '28S ribosomal RNA', inferred: 'Large', assignment: 'Large', reason: 'rRNA annotation: 28S ribosomal RNA', overridden: false },
    { chainId: 'B2', description: '18S ribosomal RNA', inferred: 'Small', assignment: 'Small', reason: 'rRNA annotation: 18S ribosomal RNA', overridden: false },
    { chainId: 'AP', description: 'Protein GEO07301p1', inferred: 'Other', assignment: 'Other', reason: 'Insufficient evidence', overridden: false },
];

describe('SubunitReview search', () => {
    it('filters by chain, assignment and evidence without changing assignments or the total count', () => {
        const onChange = vi.fn();
        render(<SubunitReview dataset="AlignedTo" evidence={evidence} disabled={false} onChange={onChange} />);
        fireEvent.click(screen.getByText('Review AlignedTo subunit assignments (1 other / unassigned)'));
        const search = screen.getByLabelText('AlignedTo subunit assignment search');
        const table = screen.getByRole('table');

        fireEvent.change(search, { target: { value: '  b2  ' } });
        expect(within(table).queryByRole('rowheader', { name: 'A5' })).not.toBeInTheDocument();
        expect(within(table).getByRole('rowheader', { name: 'B2' })).toBeInTheDocument();
        fireEvent.change(search, { target: { value: 'LARGE' } });
        expect(within(table).getByRole('rowheader', { name: 'A5' })).toBeInTheDocument();
        expect(within(table).queryByRole('rowheader', { name: 'B2' })).not.toBeInTheDocument();
        fireEvent.change(search, { target: { value: '18s ribosomal' } });
        expect(within(table).getByRole('rowheader', { name: 'B2' })).toBeInTheDocument();
        fireEvent.change(search, { target: { value: 'unassigned' } });
        expect(within(table).getByRole('rowheader', { name: 'AP' })).toBeInTheDocument();
        fireEvent.change(search, { target: { value: 'no match' } });
        expect(screen.getByRole('status')).toHaveTextContent('No matching chains.');
        expect(screen.getByText('Review AlignedTo subunit assignments (1 other / unassigned)')).toBeInTheDocument();
        expect(onChange).not.toHaveBeenCalled();
        fireEvent.change(search, { target: { value: '' } });
        expect(within(table).getAllByRole('rowheader')).toHaveLength(3);
        expect(screen.getByLabelText('AlignedTo chain B2 subunit assignment')).toHaveValue('auto');
    });

    it('allows overrides while filtered and reflects updated assignments', () => {
        const onChange = vi.fn();
        const { rerender } = render(<SubunitReview dataset="Aligned" evidence={evidence} disabled={false} onChange={onChange} />);
        fireEvent.click(screen.getByText('Review Aligned subunit assignments (1 other / unassigned)'));
        const search = screen.getByLabelText('Aligned subunit assignment search');
        fireEvent.change(search, { target: { value: 'AP' } });
        fireEvent.change(screen.getByLabelText('Aligned chain AP subunit assignment'), { target: { value: 'Small' } });
        expect(onChange).toHaveBeenCalledWith('AP', 'Small');
        const updated = evidence.map(row => row.chainId === 'AP' ? { ...row, assignment: 'Small' as const, overridden: true } : row);
        rerender(<SubunitReview dataset="Aligned" evidence={updated} disabled={false} onChange={onChange} />);
        expect(screen.getByLabelText('Aligned chain AP subunit assignment')).toHaveValue('Small');
        fireEvent.change(search, { target: { value: '' } });
        expect(screen.getByLabelText('Aligned chain AP subunit assignment')).toHaveValue('Small');
        expect(screen.getByText('Review Aligned subunit assignments (0 other / unassigned)')).toBeInTheDocument();
    });

    it('keeps search available when changes are disabled and independent per panel', () => {
        render(<>
            <SubunitReview dataset="AlignedTo" evidence={evidence} disabled={true} onChange={vi.fn()} />
            <SubunitReview dataset="Aligned" evidence={evidence} disabled={false} onChange={vi.fn()} />
        </>);
        fireEvent.click(screen.getByText('Review AlignedTo subunit assignments (1 other / unassigned)'));
        fireEvent.click(screen.getByText('Review Aligned subunit assignments (1 other / unassigned)'));
        fireEvent.change(screen.getByLabelText('AlignedTo subunit assignment search'), { target: { value: 'A5' } });
        expect(screen.getByLabelText('AlignedTo chain A5 subunit assignment')).toBeDisabled();
        expect(screen.queryByLabelText('AlignedTo chain B2 subunit assignment')).not.toBeInTheDocument();
        expect(screen.getByLabelText('Aligned chain B2 subunit assignment')).toBeInTheDocument();
    });
});
