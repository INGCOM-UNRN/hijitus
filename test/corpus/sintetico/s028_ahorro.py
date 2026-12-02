"""Interés compuesto y ahorro."""
meta = 12000
ahorro_mensual = 500
saldo = 0
meses = 0
while saldo < meta:
    saldo += ahorro_mensual
    meses += 1
print("Llegás a la meta en " + str(meses) + " meses")
