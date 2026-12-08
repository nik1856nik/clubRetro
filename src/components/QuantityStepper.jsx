export default function QuantityStepper({ value, onChange, label = 'Quantity' }) {
  return (
    <div className="product-quantity" role="group" aria-label={label}>
      <button type="button" aria-label="Decrease quantity" disabled={value <= 1} onClick={() => onChange(value - 1)}>−</button>
      <output aria-label="Quantity">{value}</output>
      <button type="button" aria-label="Increase quantity" disabled={value >= Number.MAX_SAFE_INTEGER} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}
