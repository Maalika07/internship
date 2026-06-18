import pandas as pd
import random

csv_path = r"d:\AI_Internship\Project\backend\services\realistic_airport_dataset_improved.csv"

# Known prefixes
international_prefixes = ['EK', 'QR', 'BA', 'AF', 'LH', 'SQ', 'CX', 'UA']
domestic_prefixes = ['6E', 'SG', 'UK', 'IX', 'AI'] # AI handles both, but heavily domestic for India

print(f"Reading dataset from {csv_path}...")
df = pd.read_csv(csv_path)

if 'flight_type' in df.columns:
    print("Column 'flight_type' already exists. Re-evaluating...")
else:
    print("Adding 'flight_type' column...")

def get_flight_type(flight_id):
    if not isinstance(flight_id, str):
        return 'Domestic'
    
    # Check prefixes
    for prefix in international_prefixes:
        if flight_id.startswith(prefix):
            return 'International'
            
    for prefix in domestic_prefixes:
        if flight_id.startswith(prefix):
            # Let AI be 30% international, others domestic
            if prefix == 'AI' and random.random() < 0.3:
                return 'International'
            return 'Domestic'
            
    # Default fallback
    return 'Domestic' if random.random() < 0.8 else 'International'

df['flight_type'] = df['flight_id'].apply(get_flight_type)

print("Saving updated dataset...")
df.to_csv(csv_path, index=False)
print("Done!")
