saldo=100
movimientos = [("deposito", 500), ("extraccion", 1500), ("extraccion", 200)]
for tipo, monto in movimientos:
    if tipo == "deposito":
        saldo = saldo + monto
    elif monto > saldo:
        print("Fondos insuficientes para extraer", monto)
    else:
        saldo=saldo - monto
print("Saldo final:", saldo)
